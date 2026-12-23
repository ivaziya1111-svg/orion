import { clean, json } from '../../lib/util.js';

// GET /api/channel-playlists?id=UC...&page=TOKEN
// A channel's public playlists, 50 per page. Costs 1 YouTube quota unit per call.
export async function onRequestGet({ request, env }) {
  if (!env.YT_API_KEY) return json({ error: 'YT_API_KEY is not configured on the server.' }, 500);
  const q = new URL(request.url).searchParams;
  const channelId = q.get('id') || '';
  if (!/^UC[A-Za-z0-9_-]{22}$/.test(channelId)) return json({ error: 'Bad channel id.' }, 400);

  const params = new URLSearchParams({ part: 'snippet,contentDetails', channelId, maxResults: '50', key: env.YT_API_KEY });
  if (q.get('page')) params.set('pageToken', q.get('page'));
  const r = await fetch('https://www.googleapis.com/youtube/v3/playlists?' + params);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return json({ error: `YouTube API: ${d?.error?.message || r.status}` }, 502);

  const inLib = new Set(((await env.YT.get('playlists', 'json')) || []).map((p) => p.id));
  const playlists = (d.items || [])
    .filter((p) => (p.contentDetails?.itemCount || 0) > 0)
    .map((p) => ({
      kind: 'playlist',
      id: p.id,
      title: clean(p.snippet?.title),
      channel: clean(p.snippet?.channelTitle, 100),
      count: p.contentDetails.itemCount,
      thumbnail: p.snippet?.thumbnails?.high?.url || p.snippet?.thumbnails?.medium?.url || null,
      in_library: inLib.has(p.id),
    }));
  return json({ playlists, next: d.nextPageToken || null });
}
