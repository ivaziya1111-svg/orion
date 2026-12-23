import { clean, json, parseISODuration } from '../../lib/util.js';
import { EMBED_SIZE, isVertical } from '../../lib/vertical.js';

// GET /api/channel?id=UC...         -> a channel's latest uploads
// GET /api/channel?video=VIDEO_ID   -> same, for the channel that owns that video
//
// Returns { channel: { id, title }, videos: [...] } in the same shape as /api/search results.
// Newest first, at most MAX videos, no paging: the list has an end on purpose.
// Costs ~4 YouTube quota units per call (search costs 100), so it is not counted against the
// daily search cap. Like /api/search it has no auth check of its own and relies on the same
// middleware that protects the rest of /api.
//
// Filters: embeddable only, public only, no live/upcoming, no vertical (portrait) videos.
// The channel's "UULF" playlist (long-form uploads) is read first, falling back to the full uploads
// playlist. MIN_SECONDS (env) is optional and defaults to 0.

const MAX = 30;
const API = 'https://www.googleapis.com/youtube/v3/';

async function yt(path, params, key) {
  const r = await fetch(API + path + '?' + new URLSearchParams({ ...params, key }), { cf: { cacheTtl: 600, cacheEverything: true } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`YouTube API: ${d?.error?.message || r.status}`);
  return d;
}

export async function onRequestGet({ request, env }) {
  if (!env.YT_API_KEY) return json({ error: 'YT_API_KEY is not configured on the server.' }, 500);
  const key = env.YT_API_KEY;
  const minSeconds = Number.isFinite(parseInt(env.MIN_SECONDS, 10)) ? parseInt(env.MIN_SECONDS, 10) : 0;

  const q = new URL(request.url).searchParams;
  let channelId = q.get('id') || '';
  try {
    if (!channelId) {
      const vid = q.get('video') || '';
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return json({ error: 'Bad video id.' }, 400);
      const v = await yt('videos', { part: 'snippet', id: vid }, key);
      channelId = v.items?.[0]?.snippet?.channelId || '';
    }
    if (!/^UC[A-Za-z0-9_-]{22}$/.test(channelId)) return json({ error: 'Channel not found.' }, 404);

    const c = await yt('channels', { part: 'snippet,contentDetails', id: channelId }, key);
    const ch = c.items?.[0];
    const uploads = ch?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploads) return json({ error: 'Channel not found.' }, 404);

    // The uploads playlist is newest first. Ask for more than MAX because some get filtered out.
    let pl = null, longForm = false;
    try {
      pl = await yt('playlistItems', { part: 'contentDetails', playlistId: 'UULF' + channelId.slice(2), maxResults: '50' }, key);
      longForm = (pl.items || []).length > 0;
    } catch { /* no long-form playlist for this channel */ }
    if (!longForm) pl = await yt('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: '50' }, key);
    const ids = (pl.items || []).map((i) => i.contentDetails?.videoId).filter(Boolean);
    const vd = ids.length
      ? await yt('videos', { part: 'contentDetails,statistics,status,snippet,player', id: ids.join(','), ...EMBED_SIZE }, key)
      : { items: [] };

    const byId = new Map((vd.items || []).map((v) => [v.id, v]));
    const videos = [];
    for (const id of ids) {                                   // keep uploads order
      const v = byId.get(id);
      if (!v) continue;
      const duration = parseISODuration(v.contentDetails?.duration);
      if (isVertical(v) || duration < minSeconds) continue;
      const sn = v.snippet || {};
      if (sn.liveBroadcastContent && sn.liveBroadcastContent !== 'none') continue;
      if (v.status?.embeddable === false || (v.status?.privacyStatus && v.status.privacyStatus !== 'public')) continue;
      videos.push({
        kind: 'video',
        id,
        title: clean(sn.title),
        channel: clean(sn.channelTitle, 100),
        duration,
        views: Number(v.statistics?.viewCount) || 0,
        year: (sn.publishedAt || '').slice(0, 4),
        thumbnail: sn.thumbnails?.high?.url || sn.thumbnails?.medium?.url || null,
        embeddable: true,
        live: false,
      });
      if (videos.length >= MAX) break;
    }
    return json({ channel: { id: channelId, title: clean(ch.snippet?.title, 100) }, videos });
  } catch (e) {
    return json({ error: e.message || 'Failed to load channel.' }, 502);
  }
}
