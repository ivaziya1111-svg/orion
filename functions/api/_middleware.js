import { CORS, json, safeEqual } from '../../lib/util.js';

// Every /api/* route needs the shared secret: Authorization: Bearer <API_TOKEN>
export async function onRequest({ request, env, next }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  let res;
  if (!env.API_TOKEN) {
    res = json({ error: 'API_TOKEN is not configured on the server.' }, 500);
  } else {
    const got = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    try {
      res = (await safeEqual(got, env.API_TOKEN)) ? await next() : json({ error: 'unauthorized' }, 401);
    } catch (e) {
      // An uncaught error in a route (e.g. KV's daily write limit) would otherwise reach the page as a
      // bare "HTTP 502/500". Return it as JSON so the UI shows the real reason.
      res = json({ error: 'Server error: ' + (e?.message || e) }, 500);
    }
  }

  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}
