const siteFavicon='<link rel="icon" href="/app-icon.png" type="image/png"><link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">';
async function accountTheme(env,identity) {
  const record=await env.DB.prepare("SELECT body FROM records WHERE owner=? AND id=? AND type='appearance'")
    .bind(identity.id,appearanceRecordId).first();
  const prefs=validatedPlannerBody('appearance',record?.body);
  return {name:prefs?.theme || 'system',accent:prefs?.accent || 'default'};
}
function accountLayout(title,intro,content,{signIn=false,theme='system',welcome=false}={}) {
  return `<!doctype html><html lang="en" data-theme="${theme.name || theme}" data-accent="${theme.accent || 'default'}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">${siteFavicon}<title>${title==='Semester Desk'?'Sign in':title} | Semester Desk</title>
  <style>${portalStyles}</style></head><body><main class="portal${signIn?' sign-in':''}">
  <header class="portal-nav"><span class="portal-brand"><img class="portal-mark" src="/favicon.svg" width="30" height="30" alt="">
  <span>Semester <span class="portal-brand-accent">Desk</span></span></span>${signIn||welcome?'':'<a href="/?settings=1">Back to settings</a>'}</header>
  <header><h1>${title}</h1><p>${intro}</p></header>
  ${content}</main></body></html>`;
}
