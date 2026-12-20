import {buildDemoArchive,publishDemoReleases} from './demo-releases.mjs';
import {execFileSync} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const files=['.gitignore','docs/solstice.png','docs/analytics.png','README.md','LICENSE','THIRD-PARTY-NOTICES.md','build.mjs','package.json','package-lock.json','drizzle/meta/_journal.json'];
const directories=[
  ['demo',/^(?:[\w-]+\.(?:js|css)|wrangler\.jsonc)$/],
  ['worker',/^[\w-]+\.(?:js|mjs|css|html)$/],
  ['worker/fonts',/^(?:dm-sans|dm-serif-display|google-sans)[\w-]*\.(?:woff2|txt)$/],
  ['portable',/^(?:[\w-]+\.(?:js|mjs|css)|README\.md|app-icon(?:-192)?\.png|favicon\.svg|wrangler\.example\.jsonc)$/],
  ['portable/migrations',/^\d{4}_[\w_]+\.sql$/],
  ['drizzle',/^\d{4}_[\w_]+\.sql$/],
  ['scripts',/^[\w-]+\.mjs$/]
];
async function sourcePaths(directory) {
  const sources=[...files];
  for (const [prefix,pattern] of directories) {
    const entries=await readdir(join(directory,prefix),{withFileTypes:true}).catch(error=>{
      if (error.code==='ENOENT') return [];
      throw error;
    });
    for (const entry of entries) if (entry.isFile() && pattern.test(entry.name)) sources.push(prefix+'/'+entry.name);
  }
  return sources.sort();
}
async function localJSON(path) {
  try {return JSON.parse(await readFile(join(root,path),'utf8'));}
  catch (error) {if (error.code!=='ENOENT') throw error; return {};}
}
async function exportSource(destination) {
  const live=await localJSON('portable/wrangler.jsonc');
  const hosted=await localJSON('.openai/hosting.json');
  const blocked=[hosted.project_id,...Object.values(live.vars || {}),...(live.d1_databases || []).map(db=>db.database_id)]
    .filter(value=>typeof value==='string' && value.length>=12);
  const sources=await sourcePaths(root);
  for (const path of sources) {
    const content=await readFile(join(root,path));
    if (path.endsWith('.woff2') || path.endsWith('.png')) continue;
    const text=content.toString('utf8');
    if (blocked.some(value=>text.includes(value)) || /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sb_secret_|gh[pousr]_)[a-zA-Z0-9_-]{20,}/.test(text))
      throw Error('A private deployment value was found in '+path+'.');
  }
  const exportList=new Set(sources);
  for (const path of await sourcePaths(destination)) if (!exportList.has(path)) await rm(join(destination,path));
  for (const path of sources) {
    const target=join(destination,path);
    await mkdir(dirname(target),{recursive:true});
    await copyFile(join(root,path),target);
  }
}
function command(file,args,options={}) {
  return execFileSync(file,args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','inherit'],maxBuffer:24*1024*1024,...options});
}
const args=process.argv.slice(2);
if (args[0]==='--export') {
  if (!args[1]) throw Error('Choose a directory for the source export.');
  const destination=resolve(args[1]);
  if (destination===root) throw Error('Choose a separate source export directory.');
  await mkdir(destination,{recursive:true});
  await exportSource(destination);
  console.log('Source exported to '+destination);
} else {
  const settings=await localJSON('.release.local.json');
  const repository=settings.repository;
  const branch=settings.branch || 'main';
  const releaseVersionIndex=args.indexOf('--version');
  const releaseVersion=releaseVersionIndex>=0?args[releaseVersionIndex+1]:null;
  if (releaseVersionIndex>=0 && (!releaseVersion || !/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(?:0|[1-9]\d*))?$/.test(releaseVersion)))
    throw Error('Use a SemVer version such as v0.24.0 or v0.24.0-beta.1.');
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/.test(repository || '')) throw Error('Set your GitHub repository in .release.local.json.');
  command('git',['check-ref-format','--branch',branch]);
  command('npm',['run','build:email'],{stdio:'inherit'});
  command(process.execPath,['--check','portable/dist/index.mjs'],{stdio:'inherit'});
  command(process.execPath,['scripts/test-features.mjs'],{stdio:'inherit'});
  command('npm',['run','build:demo'],{stdio:'inherit'});
  const git=(params,cwd=root)=>command('git',['-c','credential.helper=','-c','credential.helper=!gh auth git-credential',...params],{cwd});
  let demoBuilds=[];
  const checkout=await mkdtemp(join(tmpdir(),'semester-desk-source-'));
  try {
    git(['clone','--branch',branch,'--single-branch','--tags',repository,checkout]);
    const head=git(['rev-parse','HEAD'],checkout).trim();
    if (settings.publishedCommit && settings.publishedCommit!==head)
      throw Error('GitHub has commits outside the last release. Review them before publishing this working copy.');
    await exportSource(checkout);
    await mkdir(join(checkout,'docs'),{recursive:true});
    for (const file of ['index.html','.nojekyll']) await copyFile(join(root,'dist/demo',file),join(checkout,'docs',file));
    git(['add','--all'],checkout);
    if (git(['status','--porcelain'],checkout).trim()) {
      const account=JSON.parse(command('gh',['api','user']));
      const email=account.id+'+'+account.login+'@users.noreply.github.com';
      const text=args.filter((arg,index)=>arg!=='--source-only' && arg!=='--version' &&
        (releaseVersionIndex<0 || index!==releaseVersionIndex+1)).join(' ') || 'Release Semester Desk';
      git(['-c','user.name=Semester Desk release','-c','user.email='+email,'commit','-m',text],checkout);
      git(['push','origin','HEAD:refs/heads/'+branch],checkout);
    }
    settings.publishedCommit=git(['rev-parse','HEAD'],checkout).trim();
    await writeFile(join(root,'.release.local.json'),JSON.stringify(settings,null,2)+'\n');
    // Only archive fictional, self-contained demos. The manifest stays in the admin Worker.
    if (settings.deployDemo && /^https:\/\/[a-z0-9.-]+$/.test(settings.demoOrigin)) {
      if (settings.publishDemoReleases===true) {
        if (!releaseVersion) throw Error('Choose a SemVer tag with --version, for example --version v0.24.0.');
        demoBuilds=await buildDemoArchive(checkout,join(root,'dist/demo/releases'),releaseVersion);
      }
      const versions=[];
      const history=join(root,'dist/demo/history');
      await rm(history,{recursive:true,force:true});
      const commits=demoBuilds.length?demoBuilds.slice(-3).reverse().map(({sha,date,title},i)=>
        (i?sha:settings.publishedCommit)+'|'+date+'|'+title):git(['log','-3','--format=%H|%cs|%s'],checkout).trim().split('\n');
      for (const line of commits) {
        const [sha,date,...parts]=line.split('|');
        const prior=sha!==settings.publishedCommit;
        if (prior) {
          if (!git(['ls-tree','--name-only',sha,'docs/index.html'],checkout).trim()) continue;
          const html=git(['show',sha+':docs/index.html'],checkout)
            .replaceAll('semester-desk-sample','semester-desk-history-'+sha)
            .replace('<strong>Demo workspace</strong>','<strong>Archived sample · '+sha.slice(0,7)+'</strong>');
          await mkdir(join(history,sha),{recursive:true});
          await writeFile(join(history,sha,'index.html'),html);
        }
        versions.push({sha,date,title:parts.join('|'),repo:repository.slice(0,-4),version:settings.versions?.[sha],
          demo:settings.demoOrigin+(prior?'/history/'+sha+'/':'/')});
      }
      const filename=join(root,'portable/dist/index.mjs');
      const code=await readFile(filename,'utf8');
      if (!code.includes('const siteReleases=[];')) throw Error('Missing version manifest.');
      await writeFile(filename,code.replace('const siteReleases=[];',()=> 'const siteReleases='+JSON.stringify(versions)+';'));
      command(process.execPath,['--check',filename]);
      command(process.execPath,['scripts/test-features.mjs'],{stdio:'inherit',env:{...process.env,EXPECTED_RELEASES:String(versions.length)}});
    }
    console.log('GitHub source '+settings.publishedCommit);
  } finally {await rm(checkout,{recursive:true,force:true});}
  if (!args.includes('--source-only')) {
    const env=settings.wranglerConfigHome?{...process.env,XDG_CONFIG_HOME:settings.wranglerConfigHome}:process.env;
    const deployments=[['app','portable/wrangler.jsonc']];
    if (settings.deployDemo===true) deployments.push(['demo','demo/wrangler.jsonc']);
    for (const [label,config] of deployments) {
      try {
        const deploy=command(settings.wrangler || 'wrangler',['deploy','--config',config,'--message','Semester Desk '+settings.publishedCommit.slice(0,7)],{env,stdio:['ignore','pipe','pipe']});
        const version=deploy.match(/Current Version ID:\s*([a-f0-9-]{36})/i)?.[1];
        if (version && label==='app') {
          settings.versions=Object.fromEntries(Object.entries({...settings.versions,[settings.publishedCommit]:version}).slice(-3));
          await writeFile(join(root,'.release.local.json'),JSON.stringify(settings,null,2)+'\n');
        }
        console.log(deploy.split('\n').filter(line=>/^(Uploaded|Deployed|Current Version ID:)/.test(line)).join('\n'));
      } catch {
        throw Error('The source was published. Cloudflare rejected the '+label+' deployment. Check the Worker configuration and local Wrangler sign-in, then retry.');
      }
    }
    if (demoBuilds.length) await publishDemoReleases(demoBuilds,settings);
  }
}
