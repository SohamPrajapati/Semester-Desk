import {generateAuthenticationOptions,generateRegistrationOptions,verifyAuthenticationResponse,verifyRegistrationResponse} from '@simplewebauthn/server';

const passkeyChallengeLifetime=5*60;
const recentPasskeySession=15*60;
const passkeyJSON=value=>Response.json(value,{headers:authHeaders});
const keyEncoded=bytes=>btoa(Array.from(bytes,byte=>String.fromCharCode(byte)).join(''))
  .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const keyDecoded=value=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),char=>char.charCodeAt(0));
const recentForPasskey=identity=>identity.expiresAt-sessionLifetime+recentPasskeySession>=nowSeconds();

async function passkeyChallenge(env,purpose,options,session=null) {
  const token=randomAuthToken();
  const now=nowSeconds();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM desk_passkey_challenges WHERE expires_at<=?').bind(now),
    env.DB.prepare('INSERT INTO desk_passkey_challenges(token_hash,purpose,challenge,session_hash,expires_at) VALUES(?,?,?,?,?)')
      .bind(await tokenHash(token),purpose,options.challenge,session,now+passkeyChallengeLifetime)
  ]);
  return passkeyJSON({token,options});
}
async function consumePasskeyChallenge(env,input,purpose,session=null) {
  if (!/^[0-9a-f]{64}$/.test(input?.token || '') || typeof input?.response?.id!=='string') return null;
  return env.DB.prepare(
    'DELETE FROM desk_passkey_challenges WHERE token_hash=? AND purpose=? AND session_hash IS ? AND expires_at>? RETURNING challenge'
  ).bind(await tokenHash(input.token),purpose,session,nowSeconds()).first();
}
async function passkeyAuthRequest(request,url,env) {
  if (request.method!=='POST') return fail('Method unavailable.',405);
  if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
  const purpose=url.pathname.endsWith('/add-options') || url.pathname.endsWith('/add') ? 'register':'login';
  const registering=purpose==='register';
  const identity=registering ? await identityFor(request,env) : null;
  if (registering && (!identity || !recentForPasskey(identity))) return fail('Sign in again before adding a passkey.',403);
  const session=identity ? await tokenHash(cookieValue(request,sessionCookie)) : null;
  const rpID=url.hostname;
  if (url.pathname==='/auth/passkeys/login-options')
    return passkeyChallenge(env,purpose,await generateAuthenticationOptions({rpID,userVerification:'required'}));
  if (url.pathname==='/auth/passkeys/add-options') {
    const {results}=await env.DB.prepare('SELECT id FROM desk_passkeys WHERE workspace_id=? AND email=?')
      .bind(identity.id,identity.email).all();
    return passkeyChallenge(env,purpose,await generateRegistrationOptions({
      rpName:'Semester Desk',rpID,userID:new TextEncoder().encode(identity.id),userName:identity.email,
      excludeCredentials:results,attestationType:'none',
      authenticatorSelection:{residentKey:'required',userVerification:'required'},
      supportedAlgorithmIDs:[-7,-257]
    }),session);
  }
  if (!['/auth/passkeys/add','/auth/passkeys/login'].includes(url.pathname)) return fail('Page unavailable.',404);
  const input=await request.json().catch(()=>null);
  const pending=await consumePasskeyChallenge(env,input,purpose,session);
  if (!pending) return fail('This passkey request expired. Try again.',401);
  const expected={response:input.response,expectedChallenge:pending.challenge,expectedOrigin:url.origin,
    expectedRPID:rpID,requireUserVerification:true};
  if (registering) {
    let registration;
    try {registration=await verifyRegistrationResponse(expected);}
    catch {return fail('The passkey could not be added. Try again or choose a different device.',400);}
    const credential=registration.verified && registration.registrationInfo?.credential;
    if (!credential) return fail('The passkey could not be added.',400);
    const name=typeof input.name==='string'?input.name.trim().slice(0,60):'';
    const result=await env.DB.prepare(`INSERT INTO desk_passkeys
      (id,workspace_id,email,name,public_key,counter,created_at)
      SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM email_sessions WHERE token_hash=? AND expires_at>?)
      ON CONFLICT(id) DO NOTHING`)
      .bind(credential.id,identity.id,identity.email,name || 'Passkey',keyEncoded(credential.publicKey),credential.counter,nowSeconds(),session,nowSeconds()).run();
    return result.meta.changes?passkeyJSON({ok:true}):fail('This passkey is already linked or your sign-in has expired.',409);
  }
  const key=await env.DB.prepare('SELECT id,workspace_id,email,public_key,counter FROM desk_passkeys WHERE id=?')
    .bind(input.response.id).first();
  const configured=key && (await loginAddresses(env)).includes(key.email);
  if (!key || (!configured && (key.workspace_id===env.INVITE_ADMIN_ID || !await invited(env,key.email))))
    return fail('This passkey is unavailable. Use your email to sign in.',401);
  let authentication;
  try {
    authentication=await verifyAuthenticationResponse({...expected,credential:{
      id:key.id,publicKey:keyDecoded(key.public_key),counter:key.counter
    }});
  } catch {
    return fail('The passkey could not be verified. Try again or use your email.',401);
  }
  if (!authentication.verified) return fail('The passkey could not be verified.',401);
  const updated=await env.DB.prepare('UPDATE desk_passkeys SET counter=?,last_used_at=? WHERE id=? AND counter=?')
    .bind(authentication.authenticationInfo.newCounter,nowSeconds(),key.id,key.counter).run();
  if (!updated.meta.changes) return fail('This passkey changed. Try again.',409);
  const cookie=await createWorkspaceSession(env,key.workspace_id,key.email,configured,key.id);
  if (!cookie) return fail('This passkey is unavailable. Use your email to sign in.',401);
  const headers=new Headers(authHeaders);
  headers.append('Set-Cookie',cookie);
  headers.append('Set-Cookie',expiredVerifier);
  return Response.json({ok:true},{headers});
}
async function passkeysPage(request,url,env,identity) {
  const token=await tokenHash('passkeys:'+cookieValue(request,sessionCookie));
  if (request.method==='POST') {
    if (request.headers.get('Origin')!==url.origin) return fail('Open Semester Desk directly and try again.',403);
    const form=await request.formData().catch(()=>null);
    if (form?.get('access_token')!==token || typeof form.get('id')!=='string') return fail('Open passkey settings and try again.',403);
    await env.DB.prepare('DELETE FROM desk_passkeys WHERE id=? AND workspace_id=? AND email=?')
      .bind(form.get('id'),identity.id,identity.email).run();
    return new Response(null,{status:303,headers:{...accountHeaders,Location:'/passkeys?removed=1'}});
  }
  if (request.method!=='GET') return fail('Method unavailable.',405);
  const {results}=await env.DB.prepare('SELECT id,name,created_at,last_used_at FROM desk_passkeys WHERE workspace_id=? AND email=? ORDER BY created_at')
    .bind(identity.id,identity.email).all();
  const welcome=url.searchParams.get('welcome')==='1';
  if (welcome && results.length) return new Response(null,{status:303,headers:{...accountHeaders,Location:'/'}});
  const shortDate=date=>new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'Europe/Berlin'}).format(date*1000);
  const entries=results.map(item=>`<li><span><strong>${escapeAccessHTML(item.name)}</strong>
    <small>${item.last_used_at?'Last used '+shortDate(item.last_used_at):'Added '+shortDate(item.created_at)}</small></span>
    <form class="portal-inline-form" method="post" action="/passkeys"><input type="hidden" name="access_token" value="${token}">
    <input type="hidden" name="id" value="${escapeAccessHTML(item.id)}"><button class="remove">Remove passkey</button></form></li>`).join('');
  const manage=`<section class="portal-card"><h2>Your passkeys</h2>${entries?'<ul class="portal-list">'+entries+'</ul>':'<p>No passkeys added.</p>'}</section>`;
  const add=recentForPasskey(identity)?`<form id="passkey-add-form"><label>Passkey name (optional)
    <input name="name" maxlength="60" placeholder="e.g. Phone or password manager"></label>
    <button>${welcome?'Set up a passkey':'Add passkey'}</button></form>`:'<p>Sign in again to verify your identity before adding a passkey.</p>';
  return new Response(accountLayout(welcome?'Set up your passkey':'Passkeys',
    welcome?'Next time, sign in with your device unlock or password manager.':'Use your device unlock or password manager to sign in.',
    (url.searchParams.has('removed')?'<p class="portal-status" role="status">Passkey removed.</p>':'')+
    '<section class="portal-card">'+(welcome?'':'<h2>Add a passkey</h2>')+'<p>Email sign-in stays available on any device.</p>'+add+
    '<p id="passkey-message" class="portal-status" role="status"></p>'+
    (welcome?'<a href="/">Continue for now</a>':'')+'</section>'+(welcome?'':manage)+
    '<script src="/assets/passkey-library.js" defer></script><script src="/assets/passkeys.js" defer></script>',
    {theme:await accountTheme(env,identity),welcome}),
    {headers:{...accountHeaders,'Content-Type':'text/html; charset=utf-8'}});
}
