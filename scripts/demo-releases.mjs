import {execFileSync} from 'node:child_process';
import {mkdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// First-parent order keeps existing URLs stable when a feature branch merges.
export async function buildDemoArchive(checkout,output) {
  const git=(...args)=>execFileSync('git',args,{cwd:checkout,encoding:'utf8',maxBuffer:24*1024*1024});
  const history=git('log','--first-parent','--reverse','--format=%H|%cs|%s','--','docs/index.html').trim();
  const tags=new Set(git('tag','--list','demo-*').trim().split('\n'));
  const builds=[],headers=[];
  const downloads=join(output,'..','downloads');
  for (const dir of [output,downloads]) await rm(dir,{force:true,recursive:true});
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
    // A separate download URL keeps the original build byte-for-byte identical to Git.
    await mkdir(join(downloads,tag),{recursive:true});
    await writeFile(join(downloads,tag,'index.html'),html);
    headers.push('/downloads/'+tag+'/\n  Content-Disposition: attachment; filename="semester-desk-'+tag+'.html"');
    const pinned=tags.has(tag)?git('rev-parse','refs/tags/'+tag+'^{commit}').trim():null;
    if (pinned && git('rev-parse',pinned+':docs/index.html')!==git('rev-parse',sha+':docs/index.html'))
      throw Error('Demo history has changed for '+tag);
    builds.push({sha:pinned || sha,date,tag,number,title:parts.join('|')});
  }
  // An automation-only follow-up can publish the same demo as its parent.
  const current=builds.at(-1);
  if(current && !tags.has(current.tag) && git('rev-parse','HEAD:docs/index.html')===git('rev-parse',current.sha+':docs/index.html'))
    current.sha=git('rev-parse','HEAD').trim();
  await writeFile(join(output,'..','_headers'),headers.join('\n\n')+'\n');
  return builds;
}

export async function publishDemoReleases(builds,{repository,demoOrigin,releaseNotes={}}) {
  const repo=new URL(repository).pathname.slice(1,-4);
  const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
  const existing=new Map(gh('api','--paginate','repos/'+repo+'/releases?per_page=100','--jq',
    '.[] | [.tag_name,.draft] | @tsv').split('\n').map(line=>line.split('\t')));
  for(const [index,build] of builds.entries()) {
    const {sha,tag,number,date,title}=build;
    if(existing.has(tag)) {
      if(existing.get(tag)!=='false' || gh('api','repos/'+repo+'/commits/'+tag,'--jq','.sha')!==sha)
        throw Error('Review the existing release for '+tag+' before publishing.');
      continue;
    }
    const name='Demo '+number,summary=releaseNotes[tag],previous=builds[index-1];
    const url='https://github.com/'+repo;
    const links='[**Open '+name+'**]('+demoOrigin+'/releases/'+tag+'/)'+
      ' · [Download HTML]('+demoOrigin+'/downloads/'+tag+'/)'+
      (previous?' · [Compare with Demo '+previous.number+']('+url+'/compare/'+previous.tag+'...'+tag+')':'')+
      ' · [Source]('+url+'/tree/'+sha+')';
    const notes=links+'\n\n**'+date+'** · '+(summary?.description || title)+'\n\n'+
      'Each hosted demo uses fictional data and keeps its edits in your browser separately. '+
      'If your browser restricts local HTML files, serve the download on localhost.';
    console.log(gh('release','create',tag,'--repo',repo,'--target',sha,'--latest='+(index===builds.length-1),
      '--title',name+' · '+(summary?.title || title),'--notes',notes));
  }
}
