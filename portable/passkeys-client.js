(()=>{
  const login=document.querySelector('#passkey-login');
  const form=document.querySelector('#passkey-add-form');
  const message=document.querySelector('#passkey-message') || document.querySelector('#auth-message');
  const library=globalThis.SimpleWebAuthnBrowser;
  if (!library?.browserSupportsWebAuthn()) {
    if (form) {
      form.hidden=true;
      message.textContent='Passkeys are unavailable in this browser. You can sign in by email.';
    }
    return;
  }
  async function post(action,data) {
    const response=await fetch('/auth/passkeys/'+action,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
    });
    const result=await response.json();
    if (!response.ok) throw Error(result.error || 'Passkey request failed.');
    return result;
  }
  async function run(button,adding) {
    button.disabled=true;
    message.textContent='';
    try {
      const action=adding?'add':'login';
      const {token,options}=await post(action+'-options',{});
      const response=adding?await library.startRegistration({optionsJSON:options}):
        await library.startAuthentication({optionsJSON:options});
      await post(action,{token,response,name:adding?form.elements.name.value:undefined});
      location.replace(adding&&!new URLSearchParams(location.search).has('welcome')?'/passkeys':'/');
    } catch(error) {
      message.textContent=error.name==='NotAllowedError'?'The passkey prompt was canceled. Try again or use email.':
        error.message || 'Could not use your passkey. Try again or use email.';
    } finally {
      button.disabled=false;
    }
  }
  if (login) {
    login.hidden=false;
    login.addEventListener('click',()=>run(login,false));
  }
  form?.addEventListener('submit',event=>{
    event.preventDefault();
    run(event.submitter,true);
  });
})();
