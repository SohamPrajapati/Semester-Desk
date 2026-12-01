const signInMailIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg>';
const signInKeyIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 7a4 4 0 1 1 1 5l-2 2h-2v2H8v2H5v-3l6-6a4 4 0 0 1 2-2Z"/><path d="M16 8h.01"/></svg>';
const signInChevron='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const signInClient=`(() => {
  const emailOption=document.querySelector('#email-option');
  const form=document.querySelector('#auth-form');
  const status=document.querySelector('#auth-message');
  const send=document.querySelector('#send-email');
  const instructions=document.querySelector('#email-instructions');
  const restart=document.querySelector('#email-restart');
  const linkError=new URLSearchParams(location.search).get('signin');
  if (linkError) {
    emailOption.open=true;
    status.textContent=linkError==='google'
      ? 'Google sign-in did not finish. Try again with an invited Google account or use email.'
      : linkError==='used'
      ? 'This link expired or was already used. Request a new one.'
      : 'This sign-in link could not be verified. Request a new one or use your passkey.';
  }
  restart.addEventListener('click',()=>{
    instructions.hidden=true;
    form.hidden=false;
    status.textContent='';
    form.elements.email.focus();
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (send.disabled) return;
    const email=form.elements.email.value.trim();
    send.disabled=true;
    send.textContent='Sending…';
    status.textContent='';
    try {
      const response=await fetch('/auth/code',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})
      });
      const result=await response.json();
      if (!response.ok) throw new Error(result.error || 'Try again in a moment.');
      document.querySelector('#sent-to').textContent=email;
      form.hidden=true;
      instructions.hidden=false;
      if (emailOption.open) instructions.focus({preventScroll:true});
    } catch(error) {
      status.textContent=error instanceof TypeError?'Check your connection and try again.':
        error.message || 'Try again in a moment.';
    } finally {
      send.textContent='Send sign-in link';
      send.disabled=false;
    }
  });
})();`;

function signInPage(env,{email=''}={}) {
  const google=googleAvailable(env);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">${siteFavicon}<title>Sign in | Semester Desk</title>
  <style>${portalStyles}${signInStyles}</style></head>
  <body class="auth-page"><main class="portal auth-shell">
    <div class="auth-brand-panel">
      <img src="/favicon.svg" width="54" height="54" alt="" class="auth-mark">
      <div class="auth-brand-copy">
        <p class="auth-name">Semester <span>Desk</span></p>
        <p class="auth-description">Your workspace for classes, deadlines, projects and notes.</p>
      </div>
    </div>
    <section class="auth-content" aria-labelledby="sign-in-title">
      <div class="auth-card">
        <header class="auth-heading"><h1 id="sign-in-title">Sign in</h1><p>Use the email address on your invitation.</p></header>
        ${email?'<p class="auth-claimed" role="status">Your address has access. Choose a method to sign in.</p>':''}
        <div class="auth-options">
          ${google?googleButton():''}
          <button id="passkey-login" class="auth-option" type="button" hidden>${signInKeyIcon}<span>Use a passkey</span></button>
          <details id="email-option" class="auth-email"${email||!google?' open':''}>
            <summary class="auth-option">${signInMailIcon}<span>Sign in with email</span>${signInChevron}</summary>
            <form id="auth-form" method="post" action="/auth/code">
              <label>Email address<input name="email" type="email" autocomplete="email" required maxlength="254" value="${escapeAccessHTML(email)}"></label>
              <button id="send-email" type="submit">Send sign-in link</button>
            </form>
            <section id="email-instructions" tabindex="-1" hidden aria-labelledby="email-instructions-title">
              <h2 id="email-instructions-title">Check your inbox</h2>
              <p>Open the sign-in link sent to <strong id="sent-to"></strong>. Check spam if it hasn’t arrived.</p>
              <button id="email-restart" type="button" class="auth-option">Use another email or resend</button>
            </section>
          </details>
        </div>
        <p id="auth-message" class="portal-status" role="status"></p>
      </div>
    </section>
  </main><script src="/assets/passkey-library.js" defer></script><script src="/assets/passkeys.js" defer></script>
  <script>${signInClient}</script></body></html>`;
}
