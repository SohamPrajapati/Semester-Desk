import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,copyFile,cp,readdir} from 'node:fs/promises';

const emailAuth = process.argv.includes('--email-auth');
const optionalAsset=path=>readFile(path).catch(error=>{
  if (error.code==='ENOENT') return Buffer.alloc(0);
  throw error;
});
const [html,rich,planner,sharing,reminders,calendarExport,diaryProtection,tablesUI,tablesTools,workspaceTools,client,workspace,diaryServer,tablesAPI,templates,entry] = await Promise.all([
  'worker/page.html','worker/rich.js','worker/planner.js','worker/sharing.js','worker/reminders.js','worker/calendar-export.js','worker/diary-protection.js','worker/custom-data.js','worker/table-tools.js','worker/workspace-tools.js','worker/client.js',
  'worker/worker.mjs','worker/diary-encryption.mjs','worker/custom-data.mjs','worker/table-templates.mjs',emailAuth ? 'portable/email-entry.mjs' : 'worker/sites-entry.mjs'
].map(path=>readFile(path,'utf8')));
const [polish,habits,extras,icons,design,navigation,semester,inbox,resource] = await Promise.all(['worker/polish.css','worker/habits.js','worker/planning-extras.js','worker/desk-icons.js','worker/desk-design.css','worker/navigation.js','worker/semester.js','worker/inbox.js','worker/url.js'].map(path=>readFile(path,'utf8')));
const [shareConfig,listUI,listAPI,listOrder,shareCopy]=await Promise.all(
  ['worker/share-config.js','worker/list-layouts.js','worker/list-layouts.mjs','worker/list-order.js','worker/shared-copy.mjs'].map(path=>readFile(path,'utf8')));
const auroraStyles=await readFile('worker/aurora.css','utf8');
const fontStyles=(await Promise.all([
  ['DM Sans','400 700','dm-sans'],['DM Serif Display','400','dm-serif-display']
].map(async ([family,weight,name])=>{
  const asset=await readFile('worker/fonts/'+name+'.woff2');
  return '@font-face{font-family:"'+family+'";font-style:normal;font-weight:'+weight+
    ';font-display:swap;src:url(data:font/woff2;base64,'+asset.toString('base64')+') format("woff2")}';
}))).join('\n');
const collaboration=await readFile('worker/collaboration.js','utf8');
const discovery=await readFile('worker/discovery.js','utf8');
const workspaceStyles=await readFile('worker/collaboration.css','utf8');
const [student,studentUI,studentStyles]=await Promise.all(['worker/student.mjs','worker/student.js','worker/student.css'].map(file=>readFile(file,'utf8')));
const [shortcutModel,shortcuts,shortcutStyles]=await Promise.all(['worker/shortcut-model.js','worker/shortcuts.js','worker/shortcuts.css'].map(path=>readFile(path,'utf8')));
const [features,featureStyles,boardAPI]=await Promise.all(['worker/features.js','worker/features.css','worker/feedback.mjs'].map(file=>readFile(file,'utf8')));
const [analytics,analyticsStyles]=await Promise.all(['worker/analytics.js','worker/analytics.css'].map(file=>readFile(file,'utf8')));
const page = html.replace('</style>',fontStyles+polish+design+auroraStyles+workspaceStyles+studentStyles+shortcutStyles+featureStyles+analyticsStyles+'</style>')+[rich,planner,shareConfig,sharing,reminders,calendarExport,diaryProtection,workspaceTools,habits,extras,icons,semester,resource,navigation,collaboration,discovery,studentUI,client,tablesUI,tablesTools,listOrder,listUI,inbox,shortcutModel,shortcuts,features,analytics].join('\n')+'</script></body></html>';
if (process.argv.includes('--demo')) {
  const [sample,adapter,styles,icon]=await Promise.all(
    ['demo/sample.js','demo/workspace.js','demo/styles.css','portable/favicon.svg'].map(path=>readFile(path,'utf8')));
  const security="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  const banner='<div class="demo-banner"><p><strong>Demo workspace</strong><span>Sample data. Edits stay in this browser.</span></p>'+
    '<button type="button" class="small" id="reset-demo">Reset demo</button></div>';
  const demoPage=page.replace('<title>Semester Desk</title>',
    '<meta http-equiv="Content-Security-Policy" content="'+security+'"><title>Semester Desk Demo</title>'+
    '<link rel="icon" href="data:image/svg+xml;base64,'+Buffer.from(icon).toString('base64')+'">')
    .replace('</style>',styles+'</style>')
    .replace('<body>','<body data-demo>')
    .replace('</header>\n<main>','</header>'+banner+'\n<main>')
    .replace('</script></body>',sample+'\n'+adapter+'\n</script></body>');
  await mkdir('dist/demo',{recursive:true});
  await writeFile('dist/demo/index.html',demoPage);
  await writeFile('dist/demo/.nojekyll','');
} else if (emailAuth) {
  await mkdir('portable/dist',{recursive:true});
  const [account,link,portal,portalCSS,passkeys,passkeyClient,passkeyLibrary]=await Promise.all([
    'portable/account.mjs','portable/email-link.mjs','portable/account-pages.mjs','portable/account-pages.css',
    'portable/passkeys.mjs','portable/passkeys-client.js','node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js'
  ].map(path=>readFile(path,'utf8')));
  const accountBundle='const portalStyles='+JSON.stringify(fontStyles+portalCSS+auroraStyles)+';\n'+
    'const passkeyBrowserLibrary='+JSON.stringify(passkeyLibrary)+';\nconst passkeyScript='+JSON.stringify(passkeyClient)+
    ';\n'+portal+'\n'+passkeys;
  const [signInPage,signInCSS,googleSignInIcon,googleSans]=await Promise.all([
    readFile('portable/sign-in-page.mjs','utf8'),readFile('portable/sign-in-page.css','utf8'),
    optionalAsset('portable/google-g.png'),readFile('worker/fonts/google-sans-medium.woff2')
  ]);
  const signInFont='@font-face{font-family:"Google Sans";font-weight:500;font-display:swap;src:url(data:font/woff2;base64,'+
    googleSans.toString('base64')+') format("woff2")}';
  const signInBundle='const signInStyles='+JSON.stringify(signInFont+signInCSS)+';\nconst googleSignInIcon='+
    JSON.stringify(googleSignInIcon.toString('base64'))+';\n'+signInPage;
  const [offlineWorker,offlineAPI,offlineDevice,offlineWorkspace]=await Promise.all(
    ['offline-worker.js','offline-api.mjs','offline-device.js','offline-workspace.js'].map(name=>readFile('portable/'+name,'utf8'))
  );
  const [calendarService,adminReminder,backup,icon,brandMark,inviteLinks,google,googleLight,googleDark]=await Promise.all([
    readFile('portable/calendar-services.mjs','utf8'),readFile('portable/admin-reminder.mjs','utf8'),readFile('portable/backup.mjs','utf8'),readFile('portable/app-icon.png'),
    readFile('portable/favicon.svg','utf8'),readFile('portable/invite-links.mjs','utf8'),readFile('portable/google-sign-in.mjs','utf8'),
    optionalAsset('portable/google-button-light.png'),optionalAsset('portable/google-button-dark.png')
  ]);
  const iconSmall=await readFile('portable/app-icon-192.png');
  const services='const appIconSmall='+JSON.stringify(iconSmall.toString('base64'))+';\n'+calendarExport+'\n'+calendarService+'\n'+adminReminder+'\n'+backup+
    '\nconst appIcon='+JSON.stringify(icon.toString('base64'))+';\nconst appBrandMark='+JSON.stringify(brandMark)+
    ';\nconst googleButtonImages='+JSON.stringify({light:googleLight.toString('base64'),dark:googleDark.toString('base64')})+';';
  const emailPage=page.replace('</script></body>',offlineDevice+'\n'+offlineWorkspace+'\n</script></body>');
  const shellVersion=createHash('sha256').update(emailPage).update(entry).digest('hex').slice(0,16);
  const offlineScript=offlineWorker.replace('semester-desk-offline-v4','semester-desk-offline-'+shellVersion);
  const offlineBundle='const offlineScript='+JSON.stringify(offlineScript)+';\n'+offlineAPI;
  await writeFile('portable/dist/index.mjs','const page='+JSON.stringify(emailPage)+';\n'+semester+'\n'+resource+'\n'+shareConfig+'\n'+workspace+'\n'+student+'\n'+boardAPI+'\n'+diaryServer+'\n'+tablesAPI+'\n'+listOrder+'\n'+shortcutModel+'\n'+listAPI+'\n'+shareCopy+'\n'+templates+'\n'+accountBundle+'\n'+signInBundle+'\n'+entry+'\n'+google+'\n'+inviteLinks+'\n'+account+'\n'+link+'\n'+offlineBundle+'\n'+services);
  const directories=['drizzle','portable/migrations'];
  const migrations=(await Promise.all(directories.map(async directory=>
    (await readdir(directory)).filter(file=>file.endsWith('.sql')).sort().map(file=>directory+'/'+file)
  ))).flat();
  const statements=await Promise.all(migrations.map(path=>readFile(path,'utf8')));
  await writeFile('portable/dist/schema.sql',statements.join('\n'));
} else {
  await mkdir('dist/server',{recursive:true});
  await mkdir('dist/.openai',{recursive:true});
  await copyFile('.openai/hosting.json','dist/.openai/hosting.json').catch(error=>{
    if (error.code!=='ENOENT') throw error;
  });
  await writeFile('dist/server/index.js','const page='+JSON.stringify(page)+';\n'+semester+'\n'+resource+'\n'+shareConfig+'\n'+workspace+'\n'+student+'\n'+boardAPI+'\n'+diaryServer+'\n'+tablesAPI+'\n'+listOrder+'\n'+shortcutModel+'\n'+listAPI+'\n'+shareCopy+'\n'+templates+'\n'+entry);
  await cp('drizzle','dist/drizzle',{recursive:true});
}
