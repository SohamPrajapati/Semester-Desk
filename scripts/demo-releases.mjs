import {execFileSync} from 'node:child_process';
import {mkdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const validVersion=value=>/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(?:0|[1-9]\d*))?$/.test(value||'');

// First-parent order keeps existing hosted demo URLs stable. GitHub tags use SemVer.
export async function buildDemoArchive(checkout,output,releaseVersion) {
  if (!validVersion(releaseVersion)) throw Error('Choose a SemVer release such as v0.24.0 or v0.24.0-beta.1.');
  const git=(...args)=>execFileSync('git',args,{cwd:checkout,encoding:'utf8',maxBuffer:24*1024*1024});
  const history=git('log','--first-parent','--reverse','--format=%H|%cs|%s','--','docs/index.html').trim();
  const historyLines=history.split('\n').filter(Boolean);
  const archiveTags=new Set(git('tag','--list','demo-*').trim().split('\n'));
  const releaseByCommit=new Map();
  for (const tag of git('tag','--list','v*').trim().split('\n').filter(validVersion)) {
    const sha=git('rev-parse',tag+'^{commit}').trim();
    const prior=releaseByCommit.get(sha);
    if (!prior || tag.localeCompare(prior,undefined,{numeric:true})>0) releaseByCommit.set(sha,tag);
  }
  const builds=[],headers=[];
  const downloads=join(output,'..','downloads');
  for (const dir of [output,downloads]) await rm(dir,{force:true,recursive:true});
  const head=git('rev-parse','HEAD').trim();
  for (const [historyIndex,line] of historyLines.entries()) {
    const [sha,date,...parts]=line.split('|');
    if (!git('ls-tree','--name-only',sha,'docs/index.html').trim()) continue;
    const html=git('show',sha+':docs/index.html');
    if (!html.includes("connect-src 'none'") || !html.includes('<title>Semester Desk Demo</title>') ||
        !html.includes('semester-desk-sample') || !html.includes('<strong>Demo workspace</strong>'))
      throw Error('Expected a self-contained fictional demo in '+sha);
    const number=String(builds.length+1).padStart(3,'0');
    const archiveTag='demo-'+number;
    const current=historyIndex===historyLines.length-1;
    const tag=current?releaseVersion:(releaseByCommit.get(sha)||'v0.'+Number(number)+'.0');
    const archived=html.replaceAll('semester-desk-sample','semester-desk-'+archiveTag)
      .replace('<strong>Demo workspace</strong>','<strong>Demo '+number+'</strong>')
      .replace('<title>Semester Desk Demo</title>','<title>Semester Desk · Demo '+number+'</title>');
    await mkdir(join(output,archiveTag),{recursive:true});
    await writeFile(join(output,archiveTag,'index.html'),archived);
    // Keep old hosted demo paths while release tags move to SemVer.
    await mkdir(join(downloads,archiveTag),{recursive:true});
    await writeFile(join(downloads,archiveTag,'index.html'),html);
    headers.push('/downloads/'+archiveTag+'/\n  Content-Disposition: attachment; filename="semester-desk-'+archiveTag+'.html"');
    const pinned=archiveTags.has(archiveTag)?git('rev-parse','refs/tags/'+archiveTag+'^{commit}').trim():null;
    if (pinned && git('rev-parse',pinned+':docs/index.html')!==git('rev-parse',sha+':docs/index.html'))
      throw Error('Demo history has changed for '+archiveTag);
    builds.push({sha:pinned||sha,date,tag,archiveTag,number,title:parts.join('|')});
  }
  // An automation-only follow-up can publish the same demo as its parent.
  const current=builds.at(-1);
  if (current && !archiveTags.has(current.archiveTag) && git('rev-parse','HEAD:docs/index.html')===git('rev-parse',current.sha+':docs/index.html'))
    current.sha=head;
  await writeFile(join(output,'..','_headers'),headers.join('\n\n')+'\n');
  return builds;
}

export async function publishDemoReleases(builds,{repository,demoOrigin,releaseNotes={}}) {
  const repo=new URL(repository).pathname.slice(1,-4);
  const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
  const optionalGH=(...args)=>{
    try {return execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}
    catch {return null;}
  };
  const existing=new Map(gh('api','--paginate','repos/'+repo+'/releases?per_page=100','--jq',
    '.[] | [.tag_name,.draft] | @tsv').split('\n').map(line=>line.split('\t')));
  const commitFor=ref=>gh('api','repos/'+repo+'/commits/'+ref,'--jq','.sha');
  const tagCommit=ref=>{
    const body=optionalGH('api','repos/'+repo+'/git/ref/tags/'+ref);
    if (!body) return null;
    const object=JSON.parse(body).object;
    if (object.type==='commit') return object.sha;
    if (object.type!=='tag') return null;
    const nested=optionalGH('api','repos/'+repo+'/git/tags/'+object.sha);
    if (!nested) return null;
    const target=JSON.parse(nested).object;
    return target.type==='commit'?target.sha:null;
  };
  for (const [index,build] of builds.entries()) {
    const {sha,tag,archiveTag,number,date,title}=build;
    const summary=releaseNotes[tag]||releaseNotes[archiveTag];
    const name=tag+' · '+(summary?.title||title);
    const previous=builds[index-1];
    const links='[**Open Demo '+number+'**]('+demoOrigin+'/releases/'+archiveTag+'/)'+
      ' · [Download HTML]('+demoOrigin+'/downloads/'+archiveTag+'/)'+
      (previous?' · [Compare with '+previous.tag+'](https://github.com/'+repo+'/compare/'+previous.tag+'...'+tag+')':'')+
      ' · [Source](https://github.com/'+repo+'/tree/'+sha+')';
    const notes=links+'\n\n**'+date+'** · '+(summary?.description||title)+'\n\n'+
      'This release follows Semantic Versioning. Demo pages use fictional data and save edits separately in your browser.';
    const prerelease=/-(?:alpha|beta|rc)\./.test(tag);
    const latest=index===builds.length-1&&!prerelease;
    if (existing.has(tag)) {
      if (existing.get(tag)!=='false' || tagCommit(tag)!==sha) throw Error('Review the existing release for '+tag+' before publishing.');
      continue;
    }
    const legacy=existing.has(archiveTag)?archiveTag:null;
    const pointed=tagCommit(tag);
    if (pointed && pointed!==sha) throw Error('The tag '+tag+' already points at another commit.');
    if (!pointed) gh('api','-X','POST','repos/'+repo+'/git/refs','-f','ref=refs/tags/'+tag,'-f','sha='+sha);
    const args=legacy
      ? ['release','edit',legacy,'--repo',repo,'--tag',tag,'--target',sha,'--title',name,'--notes',notes]
      : ['release','create',tag,'--repo',repo,'--target',sha,'--title',name,'--notes',notes];
    if (prerelease) args.push('--prerelease');
    if (latest) args.push('--latest');
    console.log(gh(...args));
    if (legacy) existing.delete(legacy);
    existing.set(tag,'false');
  }
}
