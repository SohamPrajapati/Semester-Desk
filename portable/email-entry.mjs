const sessionCookie = '__Host-semester_session';
const verifierCookie = '__Host-semester_email_verifier';
const sessionLifetime = 7 * 24 * 60 * 60;
const authHeaders = {
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer'
};
const cookieOptions = '; Path=/; HttpOnly; Secure; SameSite=Lax';
const manifestLinks='<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/app-icon.png"><meta name="theme-color" content="#26356f">';
const appPage = page.replace('</head>',siteFavicon+manifestLinks+'</head>').replace('The recipient also needs an invitation to the private site.','The recipient’s email must be on the site’s invite list.')
  .replace('<!-- account-tools -->',`<section class="settings-group" aria-label="Calendar and workspace data"><h3>Calendar &amp; data</h3><ul class="settings-links">
  <li><button type="button" data-workspace-tools="calendar"><span data-desk-icon="Calendar"></span>Subscriptions &amp; notifications<span data-desk-icon="chevron"></span></button></li>
  <li><button type="button" data-workspace-tools="backup"><span data-desk-icon="backup"></span>Backup and restore<span data-desk-icon="chevron"></span></button></li></ul></section>
  <section class="settings-group" aria-label="Sign-in settings"><h3>Sign-in</h3><ul class="settings-links"><li data-site-owner hidden><a href="/access"><span data-desk-icon="Diary"></span>Site access<span data-desk-icon="chevron"></span></a></li>
  <li><a href="/account"><span data-desk-icon="email"></span><span data-account-email-label>Account email</span><span data-desk-icon="chevron"></span></a></li>
  <li><a href="/passkeys"><span data-desk-icon="account"></span>Passkeys<span data-desk-icon="chevron"></span></a></li>
  <li><form class="signout" method="post" action="/auth/logout"><button><span data-desk-icon="signout"></span>Sign out<span data-desk-icon="chevron"></span></button></form></li></ul></section>`)
  .replace('</script></body>', `
document.querySelector('.signout')?.addEventListener('submit',event=>{
  const key='semester-desk-offline-tasks-v1';
  try {
    const device=JSON.parse(localStorage.getItem(key));
    const workspace=document.querySelector('.layout').dataset.workspace;
    if (workspace && device?.workspace && device.workspace!==workspace) return;
    if (device?.queue?.length && !confirm('Sign out and discard offline edits that haven’t synced?')) {
      event.preventDefault();
      return;
    }
    localStorage.removeItem(key);
  } catch {}
});
</script></body>`)
  .replace('class="layout"','class="layout" data-workspace=""');

function configuredEmails(env) {
  return [...new Set((env.INVITED_EMAILS || '').split(/[\s,]+/).map(normalizeEmail).filter(validEmail))];
}
async function invited(env,email) {
  if (!validEmail(email)) return false;
  if ((await loginAddresses(env)).includes(email)) return true;
  return Boolean(await env.DB.prepare('SELECT email FROM email_invites WHERE email=?').bind(email).first());
}
function inviteAdmin(env,identity) {
  return typeof env.INVITE_ADMIN_ID==='string' && identity.id===env.INVITE_ADMIN_ID;
}
function escapeAccessHTML(value) {
  return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
}
function shareOrigin(env,url) {
  try {
    const origin=new URL(env.PUBLIC_SITE_ORIGIN);
    if (origin.protocol==='https:' && origin.href===origin.origin+'/') return origin.origin;
  } catch {}
  return url.origin;
}
const accessMessages = {
  added:'Address allowed. Send your friend the Semester Desk link.',
  removed:'Site access removed.',
  invalid:'Enter a valid email address.',
  protected:'This address is managed in the site configuration.',
  refresh:'Please submit the form again from this page.',
  'link-revoked':'The invitation link was revoked.'
};
// A legacy account may only have an address on its passkey or session.
const accountDirectorySQL=`WITH addresses(workspace_id,email) AS (
  SELECT workspace_id,email FROM site_account_signups
  UNION SELECT user_id,email FROM email_sessions
  UNION SELECT workspace_id,email FROM desk_passkeys
  UNION SELECT workspace_id,email FROM invited_account_email
), registered AS (
  SELECT COALESCE(changed.email,addresses.email) AS email,MIN(signup.signed_in_at) AS joined,
    MIN(keys.created_at) AS first_key
  FROM addresses
  LEFT JOIN invited_account_email changed USING(workspace_id)
  LEFT JOIN site_account_signups signup USING(workspace_id)
  LEFT JOIN desk_passkeys keys USING(workspace_id)
  WHERE addresses.workspace_id<>? AND COALESCE(changed.email,addresses.email) IS NOT NULL
  GROUP BY COALESCE(changed.email,addresses.email)
)`;
async function invitedAccounts(env,adminId) {
  const {results}=await env.DB.prepare(accountDirectorySQL+`
    SELECT invite.email,invite.added_at,registered.email IS NOT NULL AS active,joined,first_key
    FROM email_invites invite LEFT JOIN registered USING(email)
    ORDER BY active DESC,joined DESC,invite.email`).bind(adminId).all();
  return results;
}
function accessDate(seconds) {
  return new Date(seconds*1000).toLocaleDateString('en-GB',{timeZone:'Europe/Berlin',dateStyle:'medium'});
}
async function registrationInbox(request,url,env,identity) {
  if (!inviteAdmin(env,identity)) return fail('This inbox is available to the site admin.',403);
  if (request.method==='PUT') {
    if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
    const data=await request.json().catch(()=>null);
    if (!Array.isArray(data?.ids) || data.ids.length>50 || !data.ids.every(id=>typeof id==='string' && idPattern.test(id)))
      return fail('Choose valid notifications.');
    await env.DB.prepare(`INSERT OR IGNORE INTO registration_receipts(workspace_id)
      SELECT workspace_id FROM site_account_signups WHERE signed_in_at IS NOT NULL
      AND workspace_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(data.ids)).run();
    return json({ok:true});
  }
  if (request.method!=='GET') return fail('Method unavailable.',405);
  const {results}=await env.DB.prepare(`SELECT signup.workspace_id AS id,COALESCE(changed.email,signup.email) AS email,signup.signed_in_at AS signedInAt
    FROM site_account_signups signup LEFT JOIN registration_receipts receipt USING(workspace_id)
    LEFT JOIN invited_account_email changed USING(workspace_id)
    WHERE signup.signed_in_at IS NOT NULL AND receipt.workspace_id IS NULL
    ORDER BY signup.signed_in_at DESC,signup.workspace_id LIMIT 50`).all();
  return json({signups:results});
}
const siteReleases=[];
function releasePanel() {
  if (!siteReleases.length) return '';
  const [current]=siteReleases;
  const deployments='https://dash.cloudflare.com/?to=/:account/workers/services/view/semester-desk/production/deployments';
  const link=(url,text)=>'<a target="_blank" rel="noopener noreferrer" href="'+escapeAccessHTML(url)+'">'+text+'</a>';
  const rows=siteReleases.map(({date,sha,title,demo,version},i)=>{
    const rollback=i?'<details class="build-rollback"><summary>Roll back to this build</summary>'+
      '<ol><li>Check that this build supports the current database.</li>'+
      '<li>'+link(deployments,'Open Cloudflare Deployments')+' for <b>semester-desk</b>.</li>'+
      '<li>Find '+(version?'Worker version <code>'+escapeAccessHTML(version)+'</code>':'deployment <code>Semester Desk '+sha.slice(0,7)+'</code>')+
      ' and confirm <b>Rollback</b> in Cloudflare.</li></ol><small>Live code only · Data, demo and GitHub stay as they are.</small></details>':'';
    return '<article class="build-card"><div class="build-meta"><span>'+(i?'Previous '+i:'Latest published')+'</span><time>'+escapeAccessHTML(date)+'</time><code>'+sha.slice(0,7)+'</code></div>'+
      '<h3>'+escapeAccessHTML(title)+'</h3><div class="build-links">'+link(demo,'Try sample')+
      link(current.repo+(i?'/compare/'+sha+'...'+current.sha:'/commit/'+sha),i?'Compare changes':'View source')+'</div>'+rollback+'</article>';
  }).join('');
  return '<section class="portal-card version-list"><h2 id="versions">Site versions</h2><p>Compare builds in separate tabs with sample data.</p>'+rows+
    link(current.repo+'/releases','Browse all demo releases ↗')+'</section>';
}
async function capacityPanel(db) {
  const capacity=await db.prepare('SELECT count(*) AS users FROM site_account_signups').all();
  const used=Number(capacity.results[0].users);
  const bytes=capacity.meta?.size_after;
  // Free plan limits are shared. Reserve 40% for spikes, the demo and background work.
  const target=Math.floor(.60*Math.min(100000/600,5000000/50000,100000/600,500e6/5e6));
  const available=Math.max(0,Math.min(target-used,Number.isFinite(bytes)?Math.floor((300e6-bytes)/5e6):target));
  const metric=(label,value)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
  return '<section class="portal-card capacity"><h2>Workspace capacity</h2><strong>About '+available+' more accounts</strong>'+
    '<progress aria-label="Estimated capacity used" max="'+target+'" value="'+(target-available)+'"></progress>'+
    '<dl>'+metric('Registered',used)+metric('Daily user budget',target)+(Number.isFinite(bytes)?metric('Stored',(bytes/1e6).toFixed(1)+' MB'):'')+'</dl>'+
    '<details><summary>Estimate details</summary><p>Daily budget per active member</p><dl>'+
    metric('Requests','600')+metric('Rows read','50,000')+metric('Rows written','600')+metric('Storage per user','5 MB')+'</dl>'+
    '<small>Assumes daily use by all registered members · 40% buffer · Excludes pending invites</small>'+
    '<small>Heavy usage or sign-in limits can reduce capacity.</small>'+
    '<div class="build-links"><a href="https://developers.cloudflare.com/workers/platform/limits/" target="_blank" rel="noopener noreferrer">Worker limits</a>'+
    '<a href="https://developers.cloudflare.com/d1/platform/pricing/" target="_blank" rel="noopener noreferrer">Database limits</a></div></details>'+
    (siteReleases.length?'<a class="versions-link" href="#versions">Compare site versions ↓</a>':'')+'</section>';
}
async function manageSiteAccess(request,url,env,identity) {
  if (!inviteAdmin(env,identity)) return fail('Only the site owner can manage invitations.',403);
  const configured=await loginAddresses(env);
  const accessHeaders={...authHeaders,'Referrer-Policy':'same-origin','X-Frame-Options':'DENY'};
  const accessToken=await tokenHash('site-access:'+cookieValue(request,sessionCookie));
  if (request.method==='POST') {
    const origin=request.headers.get('Origin');
    if (origin && origin!=='null' && origin!==url.origin) return fail('Open Semester Desk directly and try again.',403);
    const form=await request.formData().catch(()=>null);
    if (form?.get('access_token')!==accessToken) {
      return new Response(null,{status:303,headers:{...accessHeaders,Location:'/access?result=refresh'}});
    }
    const email=normalizeEmail(form?.get('email'));
    const action=form?.get('action');
    if (['create-site-link','revoke-site-link'].includes(action)) return manageSiteLink(env,identity,form,accessHeaders);
    if (!['add','remove'].includes(action)) return fail('Choose an invite action.');
    let result;
    if (!validEmail(email)) {
      result='invalid';
    } else if (configured.includes(email)) {
      result='protected';
    } else if (action==='add') {
      await env.DB.prepare('INSERT INTO email_invites(email,added_at) VALUES(?,?) ON CONFLICT(email) DO NOTHING')
        .bind(email,nowSeconds()).run();
      result='added';
    } else {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM email_invites WHERE email=?').bind(email),
        env.DB.prepare('DELETE FROM email_sessions WHERE email=?').bind(email),
        env.DB.prepare('DELETE FROM desk_passkeys WHERE email=?').bind(email)
      ]);
      result='removed';
    }
    return new Response(null,{status:303,headers:{...accessHeaders,Location:'/access?result='+result}});
  }
  if (request.method!=='GET') return fail('Method unavailable.',405);
  const accounts=await invitedAccounts(env,identity.id);
  const registered=accounts.filter(row=>row.active).length;
  const tokenField='<input type="hidden" name="access_token" value="'+accessToken+'">';
  const details=accounts.map(({email,active,joined,added_at,first_key})=>{
    const safe=escapeAccessHTML(email);
    const history=joined?'First sign-in · '+accessDate(joined):
      active?'Registration date unavailable'+(first_key?' · First passkey '+accessDate(first_key):''):'Awaiting first sign-in';
    return '<li><div class="account-history"><strong>'+safe+'</strong><small>'+history+'</small><small>Invited · '+accessDate(added_at)+'</small></div>'+
      '<span class="registration-state" data-registered="'+Boolean(active)+'">'+(active?'Registered':'Invited')+'</span>'+
      '<form class="portal-inline-form" method="post" action="/access">'+tokenField+'<input type="hidden" name="email" value="'+safe+'">'
      +'<button type="submit" class="remove" name="action" value="remove">Remove access</button></form></li>';
  }).join('');
  const former=await env.DB.prepare(accountDirectorySQL+`
    SELECT email,joined FROM registered WHERE NOT EXISTS (SELECT 1 FROM email_invites WHERE email=registered.email)
    ORDER BY joined DESC,email`).bind(identity.id).all();
  const past=former.results.map(row=>'<li><span>'+escapeAccessHTML(row.email)+'<small>'+
    (row.joined?'First sign-in · '+accessDate(row.joined):'Registration date unavailable')+'</small></span></li>').join('');
  const result=url.searchParams.get('result');
  const message=Object.hasOwn(accessMessages,result) ? accessMessages[result] : '';
  const links=await siteInviteControls(request,url,env,identity,tokenField);
  const content=`${message?'<p class="portal-status" role="status">'+message+'</p>':''}${await capacityPanel(env.DB)}${links.content}
  <section class="portal-card"><h2>Allow a friend to sign in</h2>
  <p>Add their email, then send them your Semester Desk link. Use Sharing to grant access to specific projects or modules.</p>
  <form method="post" action="/access">${tokenField}<label>Email address<input type="email" name="email" required maxlength="254" autocomplete="off"></label>
  <button type="submit" name="action" value="add">Allow access</button></form></section>
  <section id="accounts" class="portal-card"><h2>Invited addresses</h2>
  <p>${registered} registered · ${accounts.length-registered} pending</p>
  ${details?'<ul class="portal-list">'+details+'</ul>':'<p>No friends have been added.</p>'}
  <p>Removing site access signs the person out and blocks future sign-ins. Their saved records are kept.</p>
  ${past?'<details class="past-accounts"><summary>Past accounts ('+former.results.length+')</summary><ul class="portal-list">'+past+'</ul></details>':''}</section>${releasePanel()}`;
  const headers=new Headers({...accessHeaders,'Content-Type':'text/html; charset=utf-8'});
  if (links.clearToken) headers.append('Set-Cookie',newSiteLinkCookie+'='+cookieOptions+'; Max-Age=0');
  return new Response(accountLayout('Site access','Manage who can open Semester Desk.',content,{theme:await accountTheme(env,identity)}),{headers});
}
function authURL(env) {
  const url=new URL(env.SUPABASE_URL);
  if (url.protocol!=='https:' || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname) ||
      url.port || url.pathname!=='/' || url.username || url.password || url.search || url.hash || !env.SUPABASE_PUBLISHABLE_KEY) {
    throw new Error('Email code provider is not configured.');
  }
  return url.origin+'/auth/v1';
}
function cookieValue(request,name) {
  return request.headers.get('Cookie')?.split(';').map(pair=>pair.trim())
    .find(pair=>pair.startsWith(name+'='))?.slice(name.length+1) || '';
}
async function tokenHash(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),
    byte=>byte.toString(16).padStart(2,'0')).join('');
}
const nowSeconds = () => Math.floor(Date.now()/1000);
async function identityFor(request,env) {
  const token=cookieValue(request,sessionCookie);
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const session=await env.DB.prepare('SELECT user_id,email,expires_at FROM email_sessions WHERE token_hash=? AND expires_at>?')
    .bind(await tokenHash(token),nowSeconds()).first();
  if (!session || !await invited(env,session.email)) return null;
  if (session.user_id===env.INVITE_ADMIN_ID && !(await loginAddresses(env)).includes(session.email)) return null;
  return {id:session.user_id,email:session.email,expiresAt:session.expires_at};
}
const randomAuthToken = () => crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
async function beginSession(env,user) {
  const email=normalizeEmail(user?.email);
  if (typeof user?.id!=='string' || !idPattern.test(user.id) || !await invited(env,email)) return null;
  const override=await ownerLogin(env);
  const configured=(await loginAddresses(env)).includes(email);
  const ownerAddress=override ? email===override.email : configured;
  if (ownerAddress && env.INVITE_ADMIN_ID && user.id!==(override?.provider_id || env.INVITE_ADMIN_ID)) return null;
  if (!ownerAddress && user.id===override?.provider_id) return null;
  let workspaceId=ownerAddress && env.INVITE_ADMIN_ID ? env.INVITE_ADMIN_ID : user.id;
  if (!ownerAddress && user.id===env.INVITE_ADMIN_ID) {
    if (!override) return null;
    await env.DB.prepare(`INSERT INTO invited_workspaces (provider_id,workspace_id)
      SELECT ?,? WHERE EXISTS (SELECT 1 FROM email_invites WHERE email=?)
      ON CONFLICT(provider_id) DO NOTHING`).bind(user.id,crypto.randomUUID(),email).run();
    const isolated=await env.DB.prepare('SELECT workspace_id FROM invited_workspaces WHERE provider_id=?').bind(user.id).first();
    if (!isolated || isolated.workspace_id===env.INVITE_ADMIN_ID) return null;
    workspaceId=isolated.workspace_id;
  }
  if (!ownerAddress) {
    const updated=await env.DB.prepare('SELECT workspace_id,provider_id,email FROM invited_account_email WHERE email=? OR workspace_id=? OR provider_id=?')
      .bind(email,workspaceId,user.id).all();
    if (updated.results.length) {
      const current=updated.results.find(row=>row.email===email && row.provider_id===user.id);
      if (!current) return null;
      workspaceId=current.workspace_id;
    }
  }
  return createWorkspaceSession(env,workspaceId,email,configured);
}
async function createWorkspaceSession(env,workspaceId,email,configured,passkey=null) {
  const token=randomAuthToken();
  const hash=await tokenHash(token);
  const now=nowSeconds();
  const [,created]=await env.DB.batch([
    env.DB.prepare('DELETE FROM email_sessions WHERE expires_at<=?').bind(now),
    env.DB.prepare(`INSERT INTO email_sessions (token_hash,user_id,email,expires_at)
      SELECT ?,?,?,? WHERE (? OR EXISTS (SELECT 1 FROM email_invites WHERE email=?))
        AND (? IS NULL OR EXISTS (SELECT 1 FROM desk_passkeys WHERE id=? AND workspace_id=? AND email=?))`)
      .bind(hash,workspaceId,email,now+sessionLifetime,configured?1:0,email,passkey,passkey,workspaceId,email),
    env.DB.prepare(`INSERT INTO site_account_signups (workspace_id,email,signed_in_at)
      SELECT user_id,email,? FROM email_sessions WHERE token_hash=? AND user_id<>?
      ON CONFLICT(workspace_id) DO UPDATE SET email=excluded.email WHERE site_account_signups.email IS NULL`).bind(now,hash,env.INVITE_ADMIN_ID ?? '')
  ]);
  return created.meta.changes ? sessionCookie+'='+token+cookieOptions+'; Max-Age='+sessionLifetime : null;
}
const expiredVerifier = verifierCookie+'='+cookieOptions+'; Max-Age=0';
async function signInChallenge(verifier) {
  return btoa(String.fromCharCode(...new Uint8Array(
    await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))
  ))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
async function sendLoginEmail(env,email,verifier,createUser,redirectTo=null) {
  const challenge=await signInChallenge(verifier);
  const endpoint=new URL(authURL(env)+'/otp');
  if (redirectTo) endpoint.searchParams.set('redirect_to',redirectTo);
  return fetch(endpoint.toString(),{
    method:'POST',redirect:'manual',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({email,create_user:createUser,code_challenge:challenge,code_challenge_method:'s256'})
  });
}
function exchangeEmailLink(env,code,verifier) {
  return fetch(authURL(env)+'/token?grant_type=pkce',{
    method:'POST',redirect:'manual',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({auth_code:code,code_verifier:verifier})
  });
}
async function verifiedLogin(env,user,verifier=null) {
  const pending=verifier?await pendingEmailChange(env,await tokenHash(verifier)):null;
  const changed=pending && await completePendingEmail(env,user,pending);
  if (pending && !changed) return {};
  const cookie=await beginSession(env,user);
  if (!cookie) return {};
  if (changed) return {cookie,destination:'/account?result=changed'};
  const email=normalizeEmail(user.email);
  const passkey=await env.DB.prepare('SELECT 1 FROM desk_passkeys WHERE email=? LIMIT 1').bind(email).first();
  return {cookie,destination:passkey?'/':'/passkeys?welcome=1'};
}
async function finishEmailLink(request,url,env) {
  const verifier=cookieValue(request,verifierCookie);
  const code=url.searchParams.get('code');
  const redirect = new Headers({...authHeaders,Location:'/?signin=expired'});
  redirect.append('Set-Cookie',expiredVerifier);
  if (!code || !idPattern.test(code) || !/^[0-9a-f]{64}$/.test(verifier)) return new Response(null,{status:303,headers:redirect});
  try {
    const provider=await exchangeEmailLink(env,code,verifier);
    if (provider.ok) {
      const {user}=await provider.json();
      const {cookie,destination}=await verifiedLogin(env,user,verifier);
      if (cookie) {
        redirect.set('Location',destination);
        redirect.append('Set-Cookie',cookie);
      }
    }
  } catch {
    return new Response(null,{status:303,headers:redirect});
  }
  return new Response(null,{status:303,headers:redirect});
}
async function reserveEmailRequest(env,key,requestedAt) {
  const limit=await env.DB.prepare(
    `INSERT INTO email_code_requests(email,requested_at) VALUES(?,?)
      ON CONFLICT(email) DO UPDATE SET requested_at=excluded.requested_at
      WHERE email_code_requests.requested_at<=excluded.requested_at-60`
  ).bind(key,requestedAt).run();
  return Boolean(limit.meta.changes);
}
async function authRequest(request,url,env) {
  if (request.method!=='POST') return fail('Method unavailable.',405);
  if (url.pathname==='/auth/link') return await confirmEmailLink(request,url,env);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  if (url.pathname==='/auth/logout') {
    const token=cookieValue(request,sessionCookie);
    if (/^[0-9a-f]{64}$/.test(token)) {
      await env.DB.prepare('DELETE FROM email_sessions WHERE token_hash=?').bind(await tokenHash(token)).run();
    }
    return new Response(null,{status:303,headers:{...authHeaders,Location:'/','Clear-Site-Data':'"storage"','Set-Cookie':sessionCookie+'='+cookieOptions+'; Max-Age=0'}});
  }
  if (!['/auth/code','/auth/verify'].includes(url.pathname)) return fail('Page unavailable.',404);
  const input=await request.json().catch(()=>null);
  const email=normalizeEmail(input?.email);
  if (!validEmail(email)) return fail('Enter a valid email address.');
  const sending=url.pathname==='/auth/code';
  if (!await invited(env,email)) return sending ? json({ok:true}) : fail('This code could not be verified.',401);
  if (!sending && (typeof input.token!=='string' || !/^\d{6,10}$/.test(input.token))) return fail('Enter the code from your email.');

  const base=authURL(env);
  if (sending && !await reserveEmailRequest(env,email,nowSeconds()))
    return fail('A sign-in email was requested recently. Wait one minute before requesting another.',429);
  const verifier=sending ? randomAuthToken() : null;
  let provider;
  try {
    let redirectTo;
    if (sending) {
      const state=await rememberEmailLink(env,email,verifier);
      redirectTo=new URL('/',url.origin);
      redirectTo.searchParams.set('sign_in',state);
    }
    provider=sending ? await sendLoginEmail(env,email,verifier,!(await loginAddresses(env)).includes(email),redirectTo?.href) : await fetch(base+'/verify',{
      method:'POST',redirect:'manual',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({email,token:input.token,type:'email'})
    });
  } catch {
    return fail(sending ? 'Could not reach the email provider. Wait a minute and try again.' : 'Could not verify the code right now. Try again shortly.',503);
  }
  if (provider.status===429) return fail('The email provider is limiting sign-in attempts. Wait a few minutes and try again.',429);
  if (sending) {
    if (!provider.ok) {
      const problem=await provider.json().catch(()=>null);
      if (problem?.error_code==='email_address_not_authorized') {
        return fail('Supabase cannot send to this address. The site owner needs to configure email delivery.',503);
      }
      return fail('Supabase rejected the email request. Check the latest request in Supabase Auth Logs.',503);
    }
    return new Response(JSON.stringify({ok:true}),{
      headers:{...authHeaders,'Content-Type':'application/json','Set-Cookie':verifierCookie+'='+verifier+cookieOptions+'; Max-Age=3600'}
    });
  }
  if (provider.status>=500) return fail('The email provider is temporarily unable to verify codes.',503);
  if (!provider.ok) return fail('This code could not be verified. Request a fresh code if it has expired.',401);
  const {user}=await provider.json();
  const {cookie,destination}=normalizeEmail(user?.email)===email ? await verifiedLogin(env,user) : {};
  if (!cookie) return fail('This code could not be verified.',401);
  const headers=new Headers({...authHeaders,'Content-Type':'application/json'});
  headers.append('Set-Cookie',cookie);
  headers.append('Set-Cookie',expiredVerifier);
  return new Response(JSON.stringify({ok:true,destination}),{headers});
}

export default {
  async scheduled(controller,env,ctx) {
    const instant=new Date(controller.scheduledTime);
    ctx.waitUntil((async()=>{
      try { await checkSupabaseAuth(env,instant); }
      catch { console.warn('Could not save the Supabase Auth health check.'); }
      if (instant.getUTCMinutes()<15) await clearExpiredBin(env.DB).catch(()=>console.warn('Bin cleanup deferred.'));
      await deliverScheduledPush(env,instant);
    })());
  },
  async fetch(request, env) {
    try {
      const url=new URL(request.url);
      if (url.pathname.startsWith('/invite/')) return await redeemSiteLink(request,url,env);
      if (url.pathname.startsWith('/calendar-feed/')) return await servePrivateCalendar(request,url,env);
      if (request.method==='GET' && url.pathname==='/manifest.webmanifest') return Response.json({
        id:'/',name:'Semester Desk',short_name:'Semester Desk',start_url:'/',display:'standalone',
        background_color:'#f3f6f3',theme_color:'#26356f',scope:'/',icons:[{src:'/app-icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/app-icon.png',sizes:'512x512',type:'image/png',purpose:'any'}]
      },{headers:{'Content-Type':'application/manifest+json'}});
      if (request.method==='GET' && url.pathname==='/favicon.svg') return new Response(appBrandMark,
        {headers:{'Content-Type':'image/svg+xml','Cache-Control':'public,max-age=86400','X-Content-Type-Options':'nosniff'}});
      if (request.method==='GET' && ['/app-icon.png','/app-icon-192.png','/favicon.ico'].includes(url.pathname)) return new Response(
        Uint8Array.from(atob(url.pathname==='/app-icon-192.png'?appIconSmall:appIcon),character=>character.charCodeAt(0)),{headers:{'Content-Type':'image/png','Cache-Control':'public,max-age=86400'}});
      const googleImage=url.pathname.match(/^\/assets\/google-button-(light|dark)\.png$/)?.[1];
      if (request.method==='GET' && googleImage && googleButtonImages[googleImage]) return new Response(
        Uint8Array.from(atob(googleButtonImages[googleImage]),letter=>letter.charCodeAt(0)),
        {headers:{'Content-Type':'image/png','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
      if (request.method==='GET' && url.pathname==='/offline-tasks') {
        return new Response(null,{status:303,headers:{...authHeaders,Location:'/'}});
      }
      if (request.method==='GET' && url.pathname==='/offline-worker.js') {
        return new Response(offlineScript,{headers:{...authHeaders,'Content-Type':'text/javascript; charset=utf-8','Service-Worker-Allowed':'/'}});
      }
      if (request.method==='GET' && url.pathname==='/' && (url.searchParams.has('code') || url.searchParams.has('sign_in'))) {
        if (url.searchParams.has('sign_in')) return await receivedEmailLink(request,url,env);
        const change=cookieValue(request,emailChangeCookie);
        if (change && !cookieValue(request,verifierCookie)) return await finishOwnerEmail(url,env,change);
        return await finishEmailLink(request,url,env);
      }
      if (request.method==='GET' && ['/assets/passkey-library.js','/assets/passkeys.js'].includes(url.pathname))
        return new Response(url.pathname.endsWith('library.js')?passkeyBrowserLibrary:passkeyScript,{
          headers:{'Content-Type':'text/javascript; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'public, max-age=3600'}
        });
      if (['/auth/google','/auth/google/callback'].includes(url.pathname)) return await googleSignIn(request,url,env);
      if (url.pathname.startsWith('/auth/passkeys/')) return await passkeyAuthRequest(request,url,env);
      if (url.pathname.startsWith('/auth/')) return await authRequest(request,url,env);
      const identity=await identityFor(request,env);
      if (identity && request.method==='GET' && url.pathname==='/api/workspace/sharing' && inviteAdmin(env,identity)) {
        const accounts=await invitedAccounts(env,identity.id);
        const recipients=accounts.filter(row=>row.active && row.email!==identity.email).map(row=>row.email).sort();
        return await handleSharing(request,url,env.DB,identity.id,identity.email,recipients);
      }
      if (identity && url.pathname==='/api/workspace/account-signups') return await registrationInbox(request,url,env,identity);
      if (identity && url.pathname==='/api/workspace/supabase-reminder') return await supabaseReminderAPI(request,env,identity);
      if (identity && request.method==='GET' && url.pathname==='/offline-shell') {
        return new Response(appPage.replace('data-workspace=""','data-cached-shell'),{
          headers:{...authHeaders,'Content-Type':'text/html; charset=utf-8'}
        });
      }
      if (identity && url.pathname==='/api/workspace/calendar-services') return await calendarServicesAPI(request,url,env,identity);
      if (identity && (url.pathname==='/api/workspace-backup' || url.pathname==='/api/workspace/restore-workspace')) return await workspaceBackupAPI(request,url,env,identity);
      if (identity && url.pathname==='/api/offline-tasks') return await offlineTasksAPI(request,url,env,identity);
      if (identity && url.pathname==='/passkeys') return await passkeysPage(request,url,env,identity);
      if (identity && url.pathname==='/account') return await accountPage(request,url,env,identity);
      if (identity && url.pathname==='/access') return await manageSiteAccess(request,url,env,identity);
      if (identity) {
        const content=appPage.replace('data-workspace=""','data-workspace="'+escapeAccessHTML(identity.id)+'"');
        const membership=request.method==='GET' && url.pathname==='/api/workspace'?await env.DB.prepare(
          `SELECT (SELECT signed_in_at FROM site_account_signups WHERE workspace_id=?1) AS joined,
            (SELECT MIN(instant) FROM (
              SELECT MIN(created_at) AS instant FROM desk_passkeys WHERE workspace_id=?2
              UNION ALL SELECT MIN(created_at) FROM site_invite_links WHERE owner=?2
              UNION ALL SELECT MIN(saved_at) FROM note_versions WHERE owner=?2
            )) AS first_activity`
        ).bind(identity.id,identity.id).first():null;
        return await handleWorkspace(request,env,{...identity,membership,canManageSite:inviteAdmin(env,identity)},content);
      }
      if (url.pathname==='/' && request.method==='GET') {
        return new Response(signInPage(env).replace('</head>',manifestLinks+'</head>'),{headers:{...authHeaders,'Content-Type':'text/html; charset=utf-8'}});
      }
      return fail('Sign in to open your workspace.',401);
    } catch {
      return fail('Semester Desk is temporarily unavailable. Try again shortly.',503);
    }
  }
};
