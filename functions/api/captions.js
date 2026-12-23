import { json } from '../../lib/util.js';

/**
 * GET /api/captions?url=ENCODED_YT_CAPTION_URL
 *
 * Proxies YouTube caption (VTT) files through our server so the browser
 * never makes a request to google/youtube servers for caption data.
 * Also adds CORS headers so Video.js text tracks load cleanly.
 */
export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const target = url.searchParams.get('url');

  if (!target) return json({ error: 'Missing url param.' }, 400);

  // Only allow proxying from YouTube caption servers
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return json({ error: 'Invalid URL.' }, 400);
  }

  const allowedHosts = ['www.youtube.com', 'youtube.com'];
  if (!allowedHosts.includes(parsed.hostname)) {
    return json({ error: 'URL not from an allowed host.' }, 403);
  }

  try {
    const res = await fetch(target, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Accept': 'text/vtt, text/plain, */*',
      },
    });

    const body = await res.text();

    return new Response(body, {
      status: res.status,
      headers: {
        'Content-Type': res.headers.get('content-type') || 'text/vtt; charset=utf-8',  // vtt, or json3 for /api/subs
        'Cache-Control': 'public, max-age=3600',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (e) {
    return json({ error: 'Failed to fetch captions.' }, 502);
  }
}
