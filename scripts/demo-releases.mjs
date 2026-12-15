import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// First-parent order keeps existing URLs stable when a feature branch merges.
export async function buildDemoArchive(checkout,output) {
  const git=(...args)=>execFileSync('git',args,{cwd:checkout,encoding:'utf8',maxBuffer:24*1024*1024});
  const history=git('log','--first-parent','--reverse','--format=%H|%cs|%s','--','docs/index.html').trim();
  const builds=[];
  await rm(output,{force:true,recursive:true});
  for (const line of history.split('\n').filter(Boolean)) {
    const [sha,date,...parts]=line.split('|');
    if (!git('ls-tree','--name-only',sha,'docs/index.html').trim()) continue;
    const html=git('show',sha+':docs/index.html');
    if (!html.includes("connect-src 'none'") || !html.includes('<title>Semester Desk Demo</title>') ||
        !html.includes('semester-desk-sample') || !html.includes('<strong>Demo workspace</strong>'))
      throw Error('Expected a self-contained fictional demo in '+sha);
    const number=String(builds.length+1).padStart(3,'0');
    const tag='demo-'+number;
    const archived=html.replaceAll('semester-desk-sample','semester-desk-'+tag)
      .replace('<strong>Demo workspace</strong>','<strong>Demo '+number+'</strong>')
      .replace('<title>Semester Desk Demo</title>','<title>Semester Desk · Demo '+number+'</title>');
    await mkdir(join(output,tag),{recursive:true});
    await writeFile(join(output,tag,'index.html'),archived);
    builds.push({sha,date,tag,number,title:parts.join('|'),html});
  }
  return builds;
}

export async function publishDemoReleases(builds,{repository,demoOrigin,releaseNotes={}}) {
  const repo=new URL(repository).pathname.slice(1,-4);
  const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
  const existing=new Map(gh('api','--paginate','repos/'+repo+'/releases?per_page=100','--jq',
    '.[] | [.tag_name,.draft,(.assets|length)] | @tsv').split('\n').map(line=>[line.split('\t')[0],line]));
  const pending=[];
  for(const [index,build] of builds.entries()) {
    const {sha,tag}=build;
    if(existing.has(tag)) {
      const [,draft,count]=existing.get(tag).split('\t');
      if(draft!=='false' || !Number(count) || gh('api','repos/'+repo+'/commits/'+tag,'--jq','.sha')!==sha)
        throw Error('Review the existing release for '+tag+' before publishing.');
    } else pending.push({build,index});
  }
  if(!pending.length) return;
  const dir=await mkdtemp(join(tmpdir(),'semester-desk-demo-'));
  try {
    for(const {build,index} of pending) {
      const {sha,tag,number,date,title,html}=build;
      const name='Demo '+number;
      const summary=releaseNotes[tag];
      const asset=join(dir,'semester-desk-'+tag+'.html');
      const notes=join(dir,'notes.md');
      const previous=builds[index-1];
      const url='https://github.com/'+repo;
      const links='[**Open '+name+'**]('+demoOrigin+'/releases/'+tag+'/)'+
        (previous?' · [Compare with Demo '+previous.number+']('+url+'/compare/'+previous.tag+'...'+tag+')':'')+
        ' · [Source]('+url+'/tree/'+sha+')';
      await writeFile(asset,html);
      await writeFile(notes,links+'\n\n**'+date+'** · '+(summary?.description || title)+'\n\n'+
        'Try this version with fictional data. Each hosted version keeps its edits in your browser separately.\n\n'+
        'Download **semester-desk-'+tag+'.html** below for a local copy. If your browser restricts local files, serve the file on localhost.\n');
      const result=gh('release','create',tag,'--repo',repo,'--target',sha,'--latest='+(index===builds.length-1),
        '--title',name+' · '+(summary?.title || title),'--notes-file',notes,asset);
      console.log(result);
    }
  } finally {await rm(dir,{recursive:true,force:true});}
}
