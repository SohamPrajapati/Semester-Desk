export default {
  async fetch(request, env) {
    const id = request.headers.get('oai-authenticated-user-id');
    if (id) return handleWorkspace(request, env, {
      id,
      email: request.headers.get('oai-authenticated-user-email')
    }, page);
    if (new URL(request.url).pathname === '/' && request.method === 'GET') {
      return new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>Semester Desk</title><h1>Semester Desk</h1><a href="/signin-with-chatgpt" target="_top">Sign in with ChatGPT</a>', {
        headers: {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}
      });
    }
    return fail('Sign in to open your workspace.',401);
  }
};
