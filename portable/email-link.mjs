const linkPostCookie='__Host-semester_link_confirm';
const linkHeaders={...authHeaders,'X-Frame-Options':'DENY','Referrer-Policy':'same-origin'};
const validLinkState=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
async function logLinkResult(env,result) {
  try {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM email_link_results WHERE occurred_at<?').bind(nowSeconds()-86400),
      env.DB.prepare('INSERT INTO email_link_results (occurred_at,result) VALUES (?,?)').bind(nowSeconds(),result)
    ]);
  } catch {
    // The diagnostic record must never block sign-in.
  }
}
async function rememberEmailLink(env,email,verifier) {
  const state=randomAuthToken(), hash=await tokenHash(state);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM email_link_requests WHERE expires_at<=?').bind(nowSeconds()),
    env.DB.prepare('INSERT INTO email_link_requests (state_hash,email,verifier,expires_at) VALUES (?,?,?,?)')
      .bind(hash,email,verifier,nowSeconds()+30*60)
  ]);
  return state;
}
async function finishStoredLink(env,state,code) {
  const headers=new Headers({...authHeaders,Location:'/?signin=expired'});
  headers.append('Set-Cookie',expiredVerifier);
  headers.append('Set-Cookie',linkPostCookie+'='+cookieOptions+'; Max-Age=0');
  try {
    const flow=await env.DB.prepare(
      'DELETE FROM email_link_requests WHERE state_hash=? AND expires_at>? RETURNING email,verifier'
    ).bind(await tokenHash(state),nowSeconds()).first();
    if (!flow) {
      await logLinkResult(env,'request_missing');
      return new Response(null,{status:303,headers});
    }
    const provider=await exchangeEmailLink(env,code,flow.verifier);
    if (provider.ok) {
      const {user}=await provider.json();
      if (normalizeEmail(user?.email)===flow.email) {
        const {cookie,destination}=await verifiedLogin(env,user,flow.verifier);
        if (cookie) {
          await logLinkResult(env,'signed_in');
          headers.set('Location',destination);
          headers.append('Set-Cookie',cookie);
          if (destination.startsWith('/account'))
            headers.append('Set-Cookie',emailChangeCookie+'='+cookieOptions+'; Max-Age=0');
        } else {
          await logLinkResult(env,'session_denied');
        }
      } else {
        await logLinkResult(env,'email_mismatch');
      }
    } else {
      const problem=await provider.json().catch(()=>null);
      const recognized=['flow_state_not_found','flow_state_expired','bad_code_verifier','otp_expired'];
      const reason=recognized.includes(problem?.error_code)?problem.error_code:'exchange_http_'+provider.status;
      await logLinkResult(env,reason);
      if (reason==='flow_state_not_found' || reason==='flow_state_expired') headers.set('Location','/?signin=used');
    }
  } catch {
    await logLinkResult(env,'callback_exception');
    return new Response(null,{status:303,headers});
  }
  return new Response(null,{status:303,headers});
}
async function receivedEmailLink(request,url,env) {
  const state=url.searchParams.get('sign_in'), code=url.searchParams.get('code');
  if (!validLinkState(state) || !idPattern.test(code)) {
    const reason=url.searchParams.get('error_code')==='otp_expired'?'otp_expired':'callback_invalid';
    await logLinkResult(env,reason);
    return new Response(null,{status:303,headers:{...linkHeaders,Location:'/?signin='+(reason==='otp_expired'?'used':'expired')}});
  }
  const flow=await env.DB.prepare('SELECT email,verifier FROM email_link_requests WHERE state_hash=? AND expires_at>?')
    .bind(await tokenHash(state),nowSeconds()).first();
  if (!flow) {
    await logLinkResult(env,'request_missing');
    return new Response(null,{status:303,headers:{...linkHeaders,Location:'/?signin=expired'}});
  }
  if (cookieValue(request,verifierCookie)===flow.verifier) return await finishStoredLink(env,state,code);
  const nonce=randomAuthToken();
  const formToken=await tokenHash('finish-link:'+nonce+':'+state+':'+code);
  const form=`<section class="portal-card"><p>Continue to Semester Desk as <strong>${escapeAccessHTML(flow.email)}</strong>.</p>
    <form method="post" action="/auth/link">
    <input type="hidden" name="state" value="${state}"><input type="hidden" name="code" value="${code}">
    <input type="hidden" name="confirmation" value="${formToken}"><button>Continue to Semester Desk</button></form>
    <footer><a href="/">Use another email</a></footer></section>`;
  return new Response(accountLayout('Confirm sign-in','Confirm that you opened this link.',form,{signIn:true}),
    {headers:{...linkHeaders,'Content-Type':'text/html; charset=utf-8','Set-Cookie':linkPostCookie+'='+nonce+cookieOptions+'; Max-Age=600'}});
}
async function confirmEmailLink(request,url,env) {
  const origin=request.headers.get('Origin');
  if (origin && origin!=='null' && origin!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const form=await request.formData().catch(()=>null);
  const state=form?.get('state'), code=form?.get('code');
  const nonce=cookieValue(request,linkPostCookie);
  if (!validLinkState(state) || typeof code!=='string' || !idPattern.test(code) || !validLinkState(nonce)
      || form.get('confirmation')!==await tokenHash('finish-link:'+nonce+':'+state+':'+code)) return fail('Open the link again to confirm sign-in.',403);
  return await finishStoredLink(env,state,code);
}
