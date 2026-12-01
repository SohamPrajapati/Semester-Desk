function supabaseProject(env) {
  try {
    const auth=authURL(env);
    const ref=new URL(auth).hostname.split('.')[0];
    return {ref,auth,dashboard:'https://supabase.com/dashboard/project/'+ref};
  } catch {
    return null;
  }
}
function readSupabaseHealth(db,project) {
  return db.prepare('SELECT checked_at,failures,issue,incident_at FROM supabase_auth_health WHERE project=?').bind(project.ref).first();
}
async function probeSupabaseAuth(env,project) {
  try {
    const response=await fetch(project.auth+'/settings',{
      headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Cache-Control':'no-cache','Accept':'application/json'},
      redirect:'manual',signal:AbortSignal.timeout(8000),cache:'no-store'
    });
    if (response.status===540) return 'paused';
    if (!response.ok) return 'unavailable';
    const {external}=await response.json();
    if (external?.email===true && (env.GOOGLE_SIGN_IN_ENABLED!=='1' || external.google===true)) return 'available';
  } catch {}
  return 'unavailable';
}
async function checkSupabaseAuth(env,instant) {
  const project=supabaseProject(env);
  if (!project || !env.INVITE_ADMIN_ID) return;
  const checkedAt=Math.floor(instant.getTime()/1000);
  const old=await readSupabaseHealth(env.DB,project);
  if (old && old.checked_at>=checkedAt) return;
  const result=await probeSupabaseAuth(env,project);
  const failures=result==='unavailable'?Math.min((old?.failures ?? 0)+1,2):0;
  const issue=result==='available'?null:result==='paused'?'paused':failures>=2?'unavailable':old?.issue ?? null;
  const incident=issue?(issue===old?.issue?old.incident_at:checkedAt):null;
  await env.DB.prepare(`INSERT INTO supabase_auth_health (project,checked_at,failures,issue,incident_at) VALUES (?,?,?,?,?)
    ON CONFLICT(project) DO UPDATE SET checked_at=excluded.checked_at,failures=excluded.failures,
      issue=excluded.issue,incident_at=excluded.incident_at WHERE supabase_auth_health.checked_at<excluded.checked_at`)
    .bind(project.ref,checkedAt,failures,issue,incident).run();
}
async function supabaseReminderAPI(request,env,identity) {
  const project=supabaseProject(env);
  if (!project || !inviteAdmin(env,identity)) return fail('This reminder is available to the site admin.',403);
  if (request.method!=='GET') return fail('Method unavailable.',405);
  const health=await readSupabaseHealth(env.DB,project);
  return json({dashboard:project.dashboard,issue:health?.issue ?? null,incidentAt:health?.incident_at ?? null,checkedAt:health?.checked_at ?? null});
}
async function deliverSupabaseReminder(env,device) {
  const project=supabaseProject(env);
  if (!project || !inviteAdmin(env,{id:device.owner})) return;
  const health=await readSupabaseHealth(env.DB,project);
  const cycle=health?.incident_at;
  if (!cycle) return;
  const claimed=await env.DB.prepare(`INSERT INTO supabase_check_deliveries(endpoint,cycle) VALUES (?,?)
    ON CONFLICT(endpoint) DO UPDATE SET cycle=excluded.cycle WHERE supabase_check_deliveries.cycle<excluded.cycle`)
    .bind(device.endpoint,cycle).run();
  if (!claimed.meta.changes) return;
  let delivered=false;
  try {
    const paused=health.issue==='paused';
    delivered=await sendWorkspacePush(env,device,{
      title:paused?'Semester Desk · Supabase paused':'Semester Desk · Sign-in issue',
      body:paused?'Open the Supabase dashboard to resume the project.':'Check your Supabase Auth project. Google or email sign-in may be unavailable.',
      tag:'semester-desk-supabase-check'
    },{ttl:86400,urgency:'high'});
  } finally {
    if (!delivered) await env.DB.prepare('DELETE FROM supabase_check_deliveries WHERE endpoint=? AND cycle=?')
      .bind(device.endpoint,cycle).run();
  }
}
