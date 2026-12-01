const newSiteLinkCookie='__Host-semester_new_invite';
const inviteLinkHeaders={...authHeaders,'Referrer-Policy':'same-origin','X-Frame-Options':'DENY','X-Robots-Tag':'noindex'};
const validSiteLink=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
const inviteDate=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'Europe/Berlin'});

async function manageSiteLink(env,identity,form,headers) {
  if (form.get('action')==='revoke-site-link') {
    const hash=form.get('link_id');
    if (!validSiteLink(hash)) return fail('Choose a valid invitation.');
    await env.DB.prepare('UPDATE site_invite_links SET revoked_at=? WHERE token_hash=? AND owner=? AND revoked_at IS NULL')
      .bind(nowSeconds(),hash,identity.id).run();
    return new Response(null,{status:303,headers:{...headers,Location:'/access?result=link-revoked'}});
  }
  const limit=Number(form.get('use_limit'));
  const days=Number(form.get('link_days'));
  if (!Number.isInteger(limit) || limit<1 || limit>50 || ![1,7,30].includes(days))
    return fail('Choose a use limit from 1 to 50 and a link duration.');
  const token=randomAuthToken();
  const now=nowSeconds();
  await env.DB.prepare('INSERT INTO site_invite_links(token_hash,owner,created_at,expires_at,use_limit) VALUES (?,?,?,?,?)')
    .bind(await tokenHash(token),identity.id,now,now+days*86400,limit).run();
  const responseHeaders=new Headers({...headers,Location:'/access?result=link-created'});
  responseHeaders.append('Set-Cookie',newSiteLinkCookie+'='+token+cookieOptions+'; Max-Age=300');
  return new Response(null,{status:303,headers:responseHeaders});
}
async function siteInviteControls(request,url,env,identity,tokenField) {
  const now=nowSeconds();
  const {results}=await env.DB.prepare(`SELECT link.token_hash,link.expires_at,link.use_limit,
    (SELECT COUNT(*) FROM site_invite_claims WHERE link_hash=link.token_hash) AS used
    FROM site_invite_links link WHERE link.owner=? AND link.revoked_at IS NULL AND link.expires_at>?
    ORDER BY link.created_at DESC LIMIT 50`).bind(identity.id,now).all();
  const token=cookieValue(request,newSiteLinkCookie);
  const hash=validSiteLink(token)?await tokenHash(token):null;
  const fresh=results.find(link=>link.token_hash===hash && link.used<link.use_limit);
  const origin=shareOrigin(env,url);
  const inviteUrl=fresh?origin+'/invite/'+token:'';
  const message=fresh?[
    'You’re invited to Semester Desk, a private planner for classes, deadlines, projects and notes.',
    'Open this link, enter your email, then sign in with that same address.',
    inviteUrl,
    'The invitation closes on '+inviteDate.format(fresh.expires_at*1000)+' or when all spots are claimed.'
  ].join('\n\n'):'';
  const share=inviteUrl?`<div class="verification-address current-address">
    <label>Invitation link<input id="site-invite-url" type="url" readonly value="${escapeAccessHTML(inviteUrl)}"></label>
    <div class="portal-actions">
      <button type="button" class="secondary" id="copy-site-invite" data-invite-copy="site-invite-url">Copy link</button>
      <button type="button" class="secondary" data-invite-copy="site-invite-message">Copy message</button>
      <a target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(message)}">Share on WhatsApp</a>
    </div>
    <details id="invite-message-preview"><summary>Preview the invitation message</summary>
      <textarea id="site-invite-message" rows="6" readonly aria-label="Invitation message">${escapeAccessHTML(message)}</textarea>
    </details>
    <small id="invite-copy-status" role="status">Copy the link or message before leaving this page.</small></div>
    <script>
    for (const button of document.querySelectorAll('[data-invite-copy]')) button.addEventListener('click',async()=>{
      const field=document.getElementById(button.dataset.inviteCopy);
      const status=document.querySelector('#invite-copy-status');
      try {
        await navigator.clipboard.writeText(field.value);
        status.textContent=field.id==='site-invite-url'?'Link copied.':'Invitation message copied.';
      } catch {
        const preview=field.closest('details');
        if (preview) preview.open=true;
        field.select();
        status.textContent='Text selected. Copy it to share.';
      }
    });
    </script>`:'';
  const list=results.map(link=>`<li><span><strong>${link.used} / ${link.use_limit} spots used</strong>
    <small>${link.used>=link.use_limit?'Expired · use limit reached':'Expires '+inviteDate.format(link.expires_at*1000)}</small></span>
    ${link.used<link.use_limit?`<form class="portal-inline-form" method="post" action="/access">${tokenField}
    <input type="hidden" name="link_id" value="${link.token_hash}">
    <button class="remove" name="action" value="revoke-site-link">Revoke link</button></form>`:''}</li>`).join('');
  return {clearToken:Boolean(token),content:`<section class="portal-card"><h2>Share an invitation link</h2>
    <p>Choose how many people can use this link and how long it stays open. Each guest signs in with the email they enter.</p>
    ${share}<form class="invite-link-form" method="post" action="/access">${tokenField}
    <label>Maximum new accounts<input name="use_limit" type="number" min="1" max="50" value="1" required></label>
    <label>Link expires after<select name="link_days"><option value="1">1 day</option><option value="7" selected>7 days</option><option value="30">30 days</option></select></label>
    <button name="action" value="create-site-link">Create link</button></form>
    ${list?'<ul class="portal-list">'+list+'</ul>':''}</section>`};
}
function inviteLanding(content,status=200) {
  return new Response(accountLayout('You’re invited','Join Semester Desk with your email address.',content,{signIn:true}),
    {status,headers:{...inviteLinkHeaders,'Content-Type':'text/html; charset=utf-8'}});
}
async function redeemSiteLink(request,url,env) {
  const token=url.pathname.slice('/invite/'.length);
  if (!validSiteLink(token) || !env.INVITE_ADMIN_ID) return fail('Invitation unavailable.',404);
  if (!['GET','POST'].includes(request.method)) return fail('Method unavailable.',405);
  if (request.method==='POST' && request.headers.get('Origin')!==url.origin)
    return fail('Open the invitation directly and try again.',403);
  const hash=await tokenHash(token);
  const available=`SELECT 1 FROM site_invite_links link WHERE link.token_hash=? AND link.owner=?
    AND link.revoked_at IS NULL AND link.expires_at>unixepoch()
    AND (SELECT COUNT(*) FROM site_invite_claims WHERE link_hash=link.token_hash)<link.use_limit`;
  const args=[hash,env.INVITE_ADMIN_ID];
  const expired=()=>inviteLanding('<section class="portal-card"><h2>This invitation has expired</h2>'+
    '<p>Ask the site owner for a fresh link. If you already have access, <a href="/">sign in here</a>.</p></section>',410);
  if (!await env.DB.prepare(available).bind(...args).first()) return expired();

  function formPage(message='') {
    return inviteLanding('<section class="portal-card">'+(message?'<p class="portal-status" role="status">'+message+'</p>':'')+
      '<form method="post" action="'+url.pathname+'"><label>Your email address<input type="email" name="email" required maxlength="254" autocomplete="email"></label>'+
      '<button>Claim an invitation</button></form></section>',message?400:200);
  }
  if (request.method==='GET') return formPage();
  const form=await request.formData().catch(()=>null);
  const email=normalizeEmail(form?.get('email'));
  if (!validEmail(email)) return formPage('Enter a valid email address.');

  if (!await invited(env,email)) {
    const result=await env.DB.prepare(`INSERT INTO site_invite_claims(link_hash,email,claimed_at)
      SELECT ?,?,unixepoch() WHERE EXISTS (${available}) AND NOT EXISTS (SELECT 1 FROM email_invites WHERE email=?)
      ON CONFLICT(link_hash,email) DO NOTHING`).bind(hash,email,...args,email).run();
    if (!result.meta.changes && !await invited(env,email)) return expired();
  }
  const page=signInPage(env,{email});
  return new Response(page,{headers:{...inviteLinkHeaders,'Content-Type':'text/html; charset=utf-8'}});
}
