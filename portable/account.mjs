const emailChangeCookie = '__Host-semester_change_email';
const accountHeaders = {...authHeaders,'Referrer-Policy':'same-origin','X-Frame-Options':'DENY'};
const recentSignIn = 15 * 60;
const emailChangeLifetime = 30 * 60;

async function ownerLogin(env) {
  if (!env.INVITE_ADMIN_ID) return null;
  return await env.DB.prepare('SELECT provider_id,email FROM owner_login WHERE workspace_id=?')
    .bind(env.INVITE_ADMIN_ID).first();
}
async function loginAddresses(env) {
  const override=await ownerLogin(env);
  return override ? [override.email] : configuredEmails(env);
}
async function accountPage(request,url,env,identity) {
  const title=inviteAdmin(env,identity)?'Admin email':'Account email';
  const cookie=cookieValue(request,sessionCookie);
  const formToken=await tokenHash('change-email:'+cookie);
  const recent=identity.expiresAt-sessionLifetime+recentSignIn>=nowSeconds();
  const messages={
    changed:'Your sign-in email has changed.',
    expired:'This change link could not be verified. Sign in again and request a fresh link.',
    invalid:'Enter a different email address that is not already invited.',
    delivery:'The email provider could not send the link. Wait a minute and try again.',
    cooldown:'Wait one minute before requesting another verification link.',
    rate:'The email provider is limiting how many messages it can send. Wait a few minutes and try again.',
    sender:'The email provider cannot send to that address. Check the SMTP settings in Supabase.',
    refresh:'Please submit the form again from this page.'
  };
  const result=url.searchParams.get('result');
  const session=await tokenHash(cookie);
  if (request.method==='POST') {
    const origin=request.headers.get('Origin');
    if (origin && origin!=='null' && origin!==url.origin) return fail('Open Semester Desk directly and try again.',403);
    const form=await request.formData().catch(()=>null);
    if (form?.get('access_token')!==formToken) return accountRedirect('refresh');
    if (!recent) return accountRedirect('expired');
    const email=normalizeEmail(form.get('email'));
    if (!validEmail(email) || email===identity.email || await invited(env,email)) return accountRedirect('invalid');
    const requestedAt=nowSeconds();
    if (!await reserveEmailRequest(env,'account:'+identity.id,requestedAt)) return accountRedirect('cooldown');
    const verifier=randomAuthToken();
    const hash=await tokenHash(verifier);
    let delivery;
    try {
      const flow=await rememberEmailLink(env,email,verifier);
      const redirect=new URL('/',url.origin);
      redirect.searchParams.set('sign_in',flow);
      const provider=await sendLoginEmail(env,email,verifier,true,redirect.href);
      if (!provider.ok) {
        const error=await provider.json().catch(()=>null);
        delivery=provider.status===429?'rate':error?.error_code==='email_address_not_authorized'?'sender':'delivery';
      }
    } catch {
      delivery='delivery';
    }
    await logLinkResult(env,'account_email_'+(delivery || 'accepted'));
    if (delivery) return accountRedirect(delivery);
    const pending=await env.DB.prepare(
      `INSERT INTO owner_email_requests (workspace_id,verifier_hash,session_hash,old_email,new_email,expires_at)
       SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM email_sessions
         WHERE token_hash=? AND user_id=? AND email=? AND expires_at>unixepoch())
       ON CONFLICT(workspace_id) DO UPDATE SET verifier_hash=excluded.verifier_hash,
       session_hash=excluded.session_hash,old_email=excluded.old_email,new_email=excluded.new_email,expires_at=excluded.expires_at
       WHERE owner_email_requests.expires_at<excluded.expires_at`
    ).bind(identity.id,hash,session,identity.email,email,requestedAt+emailChangeLifetime,session,identity.id,identity.email).run();
    if (!pending.meta.changes) return accountRedirect('expired');
    const headers=new Headers({...accountHeaders,Location:'/account?result=sent'});
    headers.append('Set-Cookie',expiredVerifier);
    headers.append('Set-Cookie',emailChangeCookie+'='+verifier+cookieOptions+'; Max-Age='+emailChangeLifetime);
    return new Response(null,{status:303,headers});
  }
  if (request.method!=='GET') return fail('Method unavailable.',405);
  const pending=await env.DB.prepare(
    'SELECT new_email FROM owner_email_requests WHERE workspace_id=? AND session_hash=? AND expires_at>unixepoch()'
  ).bind(identity.id,session).first();
  const requested=pending?escapeAccessHTML(pending.new_email):'';
  const message=Object.hasOwn(messages,result)?'<p class="portal-status" role="status">'+messages[result]+'</p>':
    result==='sent'&&!pending?'<p class="portal-status" role="status">This request has expired. Sign in again to send a fresh link.</p>':'';
  const deliveryStatus=pending?'<div class="current-address verification-address" role="status"><small>Verification link requested for</small>'+
    '<strong>'+requested+'</strong><small>Check your inbox and spam folder. If it hasn’t arrived, wait one minute before requesting another.</small></div>':'';
  const editor=recent
    ?'<form method="post" action="/account"><input type="hidden" name="access_token" value="'+formToken+'">'+
      '<label>New email address<input name="email" type="email" autocomplete="email" required maxlength="254" value="'+requested+'"></label>'+
      '<button>'+ (pending?'Send another verification link':'Send verification link')+'</button></form>'
    :'<p>Sign in again before changing your email. You can use your passkey.</p>';
  const content=`${message}<section class="portal-card"><h2>Current address</h2>
    <div class="current-address"><strong>${escapeAccessHTML(identity.email)}</strong><small>Used to sign in to this workspace</small></div></section>
    <section class="portal-card"><h2>Change email address</h2>
    <p>Verify the new address to keep using the same workspace. Your other devices will need to sign in again.</p>${deliveryStatus}${editor}</section>`;
  return new Response(accountLayout(title,'Manage the verified email address used to sign in.',content,{theme:await accountTheme(env,identity)}),
    {headers:{...accountHeaders,'Content-Type':'text/html; charset=utf-8'}});
}
function accountRedirect(result,clear=false,session=null) {
  const headers=new Headers({...accountHeaders,Location:'/account?result='+result});
  if (clear) headers.append('Set-Cookie',emailChangeCookie+'='+cookieOptions+'; Max-Age=0');
  if (session) headers.append('Set-Cookie',session);
  return new Response(null,{status:303,headers});
}
async function pendingEmailChange(env,verifierHash) {
  return await env.DB.prepare(
    `SELECT request.workspace_id,request.verifier_hash,request.old_email,request.new_email
      FROM owner_email_requests request
      JOIN email_sessions session ON session.token_hash=request.session_hash AND session.user_id=request.workspace_id
      WHERE request.verifier_hash=? AND request.expires_at>unixepoch()
        AND session.email=request.old_email AND session.expires_at>unixepoch()`
  ).bind(verifierHash).first();
}
async function completePendingEmail(env,user,change) {
  if (!change || typeof user?.id!=='string' || !idPattern.test(user.id) || normalizeEmail(user.email)!==change.new_email ||
      await invited(env,change.new_email)) return false;

  const owner=change.workspace_id===env.INVITE_ADMIN_ID;
  const accounts=owner?'owner_login':'invited_account_email';
  // The new provider identity must not already control a different workspace.
  const guard=`SELECT 1 FROM owner_email_requests request WHERE workspace_id=? AND verifier_hash=? AND expires_at>unixepoch()
    AND EXISTS (SELECT 1 FROM email_sessions active WHERE active.token_hash=request.session_hash
      AND active.user_id=request.workspace_id AND active.email=request.old_email AND active.expires_at>unixepoch())
    AND NOT EXISTS (SELECT 1 FROM email_invites WHERE email=request.new_email)
    AND NOT EXISTS (SELECT 1 FROM records WHERE owner=? AND owner<>request.workspace_id)
    AND NOT EXISTS (SELECT 1 FROM email_sessions WHERE (email=request.new_email OR user_id=?) AND user_id<>request.workspace_id)
    AND NOT EXISTS (SELECT 1 FROM desk_passkeys WHERE (email=request.new_email OR workspace_id=?) AND workspace_id<>request.workspace_id)
    AND NOT EXISTS (SELECT 1 FROM owner_login WHERE (email=request.new_email OR provider_id=?) AND workspace_id<>request.workspace_id)
    AND NOT EXISTS (SELECT 1 FROM invited_account_email WHERE (email=request.new_email OR provider_id=?) AND workspace_id<>request.workspace_id)
    AND NOT EXISTS (SELECT 1 FROM invited_workspaces WHERE provider_id=? AND workspace_id<>request.workspace_id)
    AND (? OR EXISTS (SELECT 1 FROM email_invites WHERE email=request.old_email))`;
  const args=[change.workspace_id,change.verifier_hash,user.id,user.id,user.id,user.id,user.id,user.id,owner?1:0];
  const changed=`SELECT 1 FROM ${accounts} WHERE workspace_id=? AND provider_id=? AND email=?`;
  const account=[change.workspace_id,user.id,change.new_email];
  if (!owner && user.id===env.INVITE_ADMIN_ID && !(await ownerLogin(env))) return false;
  const writes=[
    env.DB.prepare(`INSERT INTO ${accounts}(workspace_id,provider_id,email)
      SELECT ?,?,? WHERE EXISTS (${guard})
      ON CONFLICT(workspace_id) DO UPDATE SET provider_id=excluded.provider_id,email=excluded.email`)
      .bind(...account,...args),
    env.DB.prepare(`UPDATE OR IGNORE section_shares SET recipient_email=? WHERE recipient_email=? AND EXISTS (${changed})`)
      .bind(change.new_email,change.old_email,...account),
    env.DB.prepare(`DELETE FROM section_shares WHERE recipient_email=? AND EXISTS (${changed})`)
      .bind(change.old_email,...account),
    env.DB.prepare(`UPDATE OR IGNORE table_shares SET recipient_email=? WHERE recipient_email=? AND EXISTS (${changed})`)
      .bind(change.new_email,change.old_email,...account),
    env.DB.prepare(`DELETE FROM table_shares WHERE recipient_email=? AND EXISTS (${changed})`)
      .bind(change.old_email,...account),
    env.DB.prepare(`UPDATE desk_passkeys SET email=? WHERE workspace_id=? AND email=? AND EXISTS (${changed})`)
      .bind(change.new_email,change.workspace_id,change.old_email,...account),
    env.DB.prepare(`DELETE FROM email_sessions WHERE user_id=? AND email=? AND EXISTS (${changed})`)
      .bind(change.workspace_id,change.old_email,...account),
    env.DB.prepare('DELETE FROM owner_email_requests WHERE workspace_id=? AND verifier_hash=?')
      .bind(change.workspace_id,change.verifier_hash)
  ];
  if (!owner) writes.push(env.DB.prepare(`UPDATE email_invites SET email=? WHERE email=? AND EXISTS (${changed})`)
    .bind(change.new_email,change.old_email,...account));
  const [updated]=await env.DB.batch(writes);
  return Boolean(updated.meta.changes);
}
async function finishOwnerEmail(url,env,verifier) {
  const code=url.searchParams.get('code');
  if (!idPattern.test(code) || !/^[0-9a-f]{64}$/.test(verifier)) return accountRedirect('expired',true);
  const change=await pendingEmailChange(env,await tokenHash(verifier));
  if (!change) return accountRedirect('expired',true);
  try {
    const provider=await exchangeEmailLink(env,code,verifier);
    if (provider.ok) {
      const {user}=await provider.json();
      if (await completePendingEmail(env,user,change)) return accountRedirect('changed',true,await beginSession(env,user));
    }
  } catch {
    return accountRedirect('expired',true);
  }
  return accountRedirect('expired',true);
}
