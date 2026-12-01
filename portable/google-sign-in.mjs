const googleVerifierCookie='__Host-semester_google_verifier';
const googleAvailable=env=>env.GOOGLE_SIGN_IN_ENABLED==='1' && Boolean(googleSignInIcon);
const googleCookie=value=>googleVerifierCookie+'='+value+cookieOptions+'; Max-Age='+(value?600:0);
const googleButton=()=>'<a class="portal-google" href="/auth/google">'+
  '<img src="data:image/png;base64,'+googleSignInIcon+'" alt="" width="18" height="18">'+
  '<span>Sign in with Google</span></a>';

async function googleSignIn(request,url,env) {
  if (request.method!=='GET') return fail('Method unavailable.',405);
  if (!googleAvailable(env)) return fail('Google sign-in is unavailable.',404);
  if (url.pathname==='/auth/google') {
    const verifier=randomAuthToken();
    const endpoint=new URL(authURL(env)+'/authorize');
    endpoint.search=new URLSearchParams({
      provider:'google',redirect_to:url.origin+'/auth/google/callback',
      code_challenge:await signInChallenge(verifier),code_challenge_method:'s256',prompt:'select_account'
    });
    return new Response(null,{status:303,headers:{...authHeaders,Location:endpoint.href,'Set-Cookie':googleCookie(verifier)}});
  }
  const headers=new Headers({...authHeaders,Location:'/?signin=google','Set-Cookie':googleCookie('')});
  const verifier=cookieValue(request,googleVerifierCookie), code=url.searchParams.get('code');
  if (/^[0-9a-f]{64}$/.test(verifier) && code && idPattern.test(code)) {
    try {
      const result=await exchangeEmailLink(env,code,verifier);
      if (result.ok) {
        const {user}=await result.json();
        const email=normalizeEmail(user?.email);
        const google=user?.identities?.find(identity=>identity.provider==='google' &&
          normalizeEmail(identity.identity_data?.email)===email && identity.identity_data?.email_verified===true)?.identity_data;
        if (google) {
          const {cookie,destination}=await verifiedLogin(env,user);
          if (cookie) {
            headers.set('Location',destination);
            headers.append('Set-Cookie',cookie);
            try {await fillGoogleProfile(env,cookie,google);}
            catch { /* Profile metadata is optional. */ }
          }
        }
      }
    } catch { /* The sign-in page can recover with a new attempt. */ }
  }
  return new Response(null,{status:303,headers});
}
async function fillGoogleProfile(env,cookie,google) {
  const sessionCookieValue=cookie.split(';')[0].split('=')[1];
  if (!sessionCookieValue) return;
  const workspace=await env.DB.prepare('SELECT user_id FROM email_sessions WHERE token_hash=?')
    .bind(await tokenHash(sessionCookieValue)).first();
  const [fallbackFirst,...names]=typeof google.full_name==='string'?google.full_name.trim().split(/\s+/):[];
  const first=typeof google.given_name==='string'?google.given_name.trim():fallbackFirst || '';
  const last=typeof google.family_name==='string'?google.family_name.trim():names.join(' ');
  if (!workspace || !first) return;
  const body=JSON.stringify({first:first.slice(0,75),last:last.slice(0,75)});
  await env.DB.prepare("INSERT INTO records(owner,id,type,title,repeat,body) VALUES(?,?,'profile','Profile','none',?) ON CONFLICT(owner,id) DO NOTHING")
    .bind(workspace.user_id,profileRecordId,body).run();
}
