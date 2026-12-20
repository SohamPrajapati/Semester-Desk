import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker from '../portable/dist/index.mjs';

// Exercise the real Worker and schema without contacting a service.
const sql=new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON');
sql.exec(readFileSync(new URL('../portable/dist/schema.sql',import.meta.url),'utf8'));
function prepare(query,args=[]) {
  const statement=sql.prepare(query);
  return {
    bind:(...values)=>prepare(query,values),
    run:async()=>({meta:statement.run(...args)}),
    first:async()=>statement.get(...args) || null,
    all:async()=>({results:statement.all(...args)}),
    execute:()=>statement.columns().length?{results:statement.all(...args)}:{meta:statement.run(...args)}
  };
}
const admin=randomUUID(),member=randomUUID(),origin='https://desk.example';
const env={DB:{prepare,batch:async stmts=>stmts.map(stmt=>stmt.execute())},
  INVITE_ADMIN_ID:admin,INVITED_EMAILS:'admin@example.org,member@example.org'};
function session(id,email) {
  const token=randomBytes(32).toString('hex');
  sql.prepare('INSERT INTO email_sessions(token_hash,user_id,email,expires_at) VALUES(?,?,?,unixepoch()+3600)')
    .run(createHash('sha256').update(token).digest('hex'),id,email);
  sql.prepare('INSERT INTO site_account_signups(workspace_id,email) VALUES(?,?)').run(id,email);
  return '__Host-semester_session='+token;
}
const owner=session(admin,'admin@example.org'),guest=session(member,'member@example.org');
const board='/api/workspace/feedback';
const request=(cookie,method='GET',path=board,body,source=origin)=>worker.fetch(new Request(origin+path,{
  headers:{Cookie:cookie,Origin:source,'Content-Type':'application/json'},method,body:JSON.stringify(body)
}),env,{});
try {
  assert.equal((await request('')).status,401);
  assert.equal((await request(guest,'GET','/access')).status,403);
  const control=await (await request(owner,'GET','/access')).text();
  assert.match(control,/About 58 more accounts/);
  if (process.env.EXPECTED_RELEASES) {
    assert.equal(control.split('>Try sample</a>').length-1,Number(process.env.EXPECTED_RELEASES));
    assert.match(control,/Open Cloudflare Deployments/);
  }
  const content={message:'Please add a monthly summary.'};
  assert.equal((await request(guest,'POST',board,content,'https://other.example')).status,403);
  assert.equal((await request(guest,'POST',board,content)).status,200);
  const ideas=await (await request(owner)).json();
  assert.equal(ideas.admin,true);
  assert.ok(!JSON.stringify(ideas).includes(member) && !JSON.stringify(ideas).includes('@'));
  const filtered=async (cookie,filter)=>(await (await request(cookie,'GET',board+'?filter='+filter)).json()).posts;
  assert.equal((await filtered(owner,'mine')).length,0);
  assert.equal((await filtered(guest,'mine')).length,1);
  assert.equal((await filtered(owner,'open')).length,1);
  const topic=board+'?id='+ideas.posts[0].id;
  assert.equal((await request(owner,'POST',topic,{message:'What should it show?'})).status,200);
  const thread=await (await request(guest,'GET',topic)).json();
  assert.ok(thread.topic.mine && !thread.admin && thread.posts[0].author==='Site admin');
  assert.equal((await request(guest,'DELETE',board+'?id='+thread.posts[0].id)).status,403);
  assert.equal((await request(guest,'PUT',topic,{closed:true})).status,403);
  assert.equal((await request(owner,'PUT',topic,{closed:true})).status,200);
  assert.equal((await filtered(owner,'resolved')).length,1);
  assert.equal((await filtered(owner,'open')).length,0);
  assert.equal((await request(guest,'POST',topic,content)).status,409);
  assert.equal((await request(guest,'DELETE',topic)).status,200);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM feedback_posts').get().n,0);
  const save=entry=>request(guest,'PUT','/api/workspace/record',entry);
  const parent=randomUUID();
  assert.equal((await save({type:'semester',id:parent,title:'Winter 2026/27'})).status,200);
  for (const [format,outcome] of [['Lab','pass'],['Seminar','fail']]) {
    const id=randomUUID();
    const settings={credits:6,scale:'btu',include:false,grade:null,outcome};
    const module={id,type:'module',format,parent,title:format};
    for (const invalid of [{grade:1},{include:true},{failed:true},{outcome:'unknown'}]) {
      assert.equal((await save({...module,body:JSON.stringify({...settings,...invalid})})).status,400);
    }
    assert.equal((await save({...module,body:JSON.stringify(settings)})).status,200);
    assert.deepEqual(JSON.parse(sql.prepare('SELECT body FROM records WHERE id=?').get(id).body),settings);
    const exam={type:'assessment',id:randomUUID(),parent:id,date:'2026-12-10',title:'Assessment'};
    assert.equal((await save({...exam,body:JSON.stringify({estimate:null,result:{kind:'weighted',score:85,weight:100}})})).status,400);
    assert.equal((await save({...exam,body:JSON.stringify({estimate:null,result:null})})).status,200);
  }
  const order=['week','schedule','assessments','due','assignments','overdue','revision','habits','project'];
  const prefs={theme:'solstice',accent:'rose',creditsGoal:180,breaks:[{title:'Christmas holidays',start:'2026-12-22',end:'2027-01-04',annual:true}],layout:{order,hidden:['habits']}};
  const appearance=options=>request(guest,'PUT','/api/workspace/record',{id:'00000000-0000-4000-8000-000000000002',
    type:'appearance',title:'Appearance',body:JSON.stringify(options)});
  assert.equal((await appearance(prefs)).status,200);
  assert.equal((await appearance({...prefs,layout:{order,hidden:order}})).status,400);
  const workspace=await (await request(guest,'GET','/api/workspace')).json();
  assert.deepEqual(JSON.parse(workspace.records.find(r=>r.type==='appearance').body),prefs);
  const moduleId=sql.prepare("SELECT id FROM records WHERE type='module' LIMIT 1").get().id;
  const study={id:randomUUID(),type:'study',parent:moduleId,title:'Recurring revision',date:'2026-12-20',time:'15:00',repeat:'none',
    body:JSON.stringify({duration:45,actual:null,reference:null,days:[1,3],until:'2027-01-12'})};
  assert.equal((await save(study)).status,200);
  assert.equal((await save({...study,id:randomUUID(),body:JSON.stringify({duration:45,days:[],until:'2027-01-12'})})).status,400);
  const diary={id:randomUUID(),type:'diary',title:'Private entry',date:'2026-12-20',repeat:'none',body:'[]'};
  assert.equal((await save(diary)).status,200);
  const snapshot=await (await request(guest,'GET','/api/workspace/diary')).json();
  const packet='v1.'+'A'.repeat(16)+'.'+'B'.repeat(24);
  assert.equal((await request(guest,'PUT','/api/workspace/diary-encryption',{salt:'A'.repeat(22),verifier:packet,version:snapshot.version,
    entries:[{id:diary.id,cipher:packet}]})).status,200);
  const recovery='v2.'+packet+'.'+packet;
  assert.equal((await request(guest,'PUT','/api/workspace/diary-recovery',{salt:'A'.repeat(22),currentVerifier:packet,verifier:recovery})).status,200);
  assert.equal((await request(guest,'PUT','/api/workspace/diary-recovery',{salt:'A'.repeat(22),currentVerifier:packet,verifier:recovery})).status,409);
  const unlockedDiary={...diary,id:randomUUID(),title:'Unlocked reflection'};
  assert.equal((await save(unlockedDiary)).status,200);
  assert.equal(sql.prepare('SELECT title,body FROM records WHERE id=?').get(unlockedDiary.id).title,'Unlocked reflection');
  assert.equal((await request(guest,'PUT','/api/workspace/diary-lock-entry',{id:unlockedDiary.id,title:unlockedDiary.title,date:unlockedDiary.date,
    salt:'A'.repeat(22),cipher:packet,previousBody:'[]'})).status,200);
  assert.equal(sql.prepare('SELECT title,body FROM records WHERE id=?').get(unlockedDiary.id).title,'Encrypted diary entry');
  assert.equal(sql.prepare('SELECT body FROM records WHERE id=?').get(unlockedDiary.id).body,packet);
  assert.equal((await request(guest,'PUT','/api/workspace/diary-lock-entry',{id:unlockedDiary.id,title:unlockedDiary.title,date:unlockedDiary.date,
    salt:'A'.repeat(22),cipher:packet,previousBody:'[]'})).status,409);
  assert.equal((await request(guest,'PUT','/api/workspace/diary-unlock-entry',{id:unlockedDiary.id,title:unlockedDiary.title,date:unlockedDiary.date,
    salt:'A'.repeat(22),cipher:packet,body:'[]'})).status,200);
  assert.equal(sql.prepare('SELECT title,body FROM records WHERE id=?').get(unlockedDiary.id).title,'Unlocked reflection');
  assert.equal(sql.prepare('SELECT body FROM records WHERE id=?').get(unlockedDiary.id).body,'[]');
  const task={id:randomUUID(),type:'task',title:'Finish checklist',repeat:'none'};
  assert.equal((await save(task)).status,200);
  assert.equal((await request(guest,'PUT','/api/workspace/completion',{id:task.id,date:'',done:true})).status,200);
  assert.ok(Number(sql.prepare('SELECT completed_at FROM completions WHERE record_id=?').get(task.id).completed_at)>0);
  console.log('Pass/fail module validation, capacity, discussion access and moderation, academic breaks, theme, study recurrence, diary encryption and recovery, degree target and dashboard preferences passed.');
} finally {sql.close();}
