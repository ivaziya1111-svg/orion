import { bump, clean, getCaps, json, parseISODuration } from '../../lib/util.js';
import { logStat } from '../../lib/stats.js';
import { EMBED_SIZE, isVertical } from '../../lib/vertical.js';

// GET /api/search?q=...
// Keeps the YouTube API key server-side. Returns a plain list, nothing is dropped here except
// non-embeddable-length junk per MIN_SECONDS (optional). Vertical (portrait) videos are FLAGGED
// (vertical: true) so the client can hide or show them. To still end up with TARGET non-vertical
// results, extra search pages are fetched (up to MAX_PAGES; each page costs 100 YouTube quota units).
// The whole request counts as one search against the daily search cap.
// YouTube caps search.list at 100 CALLS per day on this key (separate from the 10,000-unit quota), and
// every extra page below is another call. TARGET 30 / MAX_PAGES 2 means most searches cost one call
// (about 100 searches a day) and only a result set that is mostly Shorts or playlists costs two.
const TARGET = 30;
const MAX_PAGES = 2;

// A spent daily quota is expected, not a crash: say so plainly. Midnight Pacific = 1:30 PM IST in winter.
function ytFail(d, status, tally) {
  const reason = d?.error?.errors?.[0]?.reason || '';
  if (reason === 'quotaExceeded' || /quota/i.test(d?.error?.message || '')) {
    if (tally) tally.spent = true;
    return json({ error: "YouTube's daily search limit is used up. It resets at midnight Pacific time (1:30 PM IST in winter).", quota: true }, 429);
  }
  return json({ error: `YouTube API: ${d?.error?.message || status}` }, 502);
}

// Wrapper: whatever happens, record how many search.list calls this request made (the key is capped
// at 100 a day) and whether it was a successful search, in a single stats write.
export async function onRequestGet(ctx) {
  const tally = { calls: 0, ok: false, spent: false };
  try {
    return await handle(ctx, tally);
  } finally {
    if (tally.calls || tally.ok || tally.spent) {
      await logStat(ctx.env, { s: tally.ok ? 1 : 0, y: tally.calls, ySpent: tally.spent });
    }
  }
}

async function handle({ request, env }, tally) {
  const q = clean(new URL(request.url).searchParams.get('q'), 120);
  if (!q) return json({ error: 'Empty query.' }, 400);
  if (!env.YT_API_KEY) return json({ error: 'YT_API_KEY is not configured on the server.' }, 500);

  const caps = await getCaps(env);
  if (caps.searches_left <= 0) {
    return json({ error: `Search is locked until tomorrow (limit ${caps.search_cap}/day).`, caps }, 429);
  }

  // music=1 (the Music tab): songs only. Category 10 is YouTube's "Music"; it needs type=video, so no
  // playlists, and "in library" means in your saved music rather than the video queue.
  const music = new URL(request.url).searchParams.get('music') === '1';
  const minSeconds = music ? 0 : (Number.isFinite(parseInt(env.MIN_SECONDS, 10)) ? parseInt(env.MIN_SECONDS, 10) : 0);
  const inLib = new Set(((await env.YT.get(music ? 'music' : 'videos', 'json')) || []).map((v) => v.id));

  const sp = new URLSearchParams({
    part: 'snippet',
    type: music ? 'video' : 'video,playlist',
    q,
    maxResults: '50',
    safeSearch: 'none',
    key: env.YT_API_KEY,
  });
  if (music) sp.set('videoCategoryId', '10');

  const results = [];
  const seen = new Set();
  let visible = 0, pages = 0, rawItems = 0, verticalCount = 0, totalResults = null;

  while (pages < MAX_PAGES && visible < TARGET) {
    let sr = await fetch('https://www.googleapis.com/youtube/v3/search?' + sp);
    if (sr.ok) tally.calls++;
    let sd = await sr.json().catch(() => ({}));
    if (!sr.ok) {
      if (pages === 0) return ytFail(sd, sr.status, tally);
      break; // keep what earlier pages gave us
    }
    if (pages === 0 && !(sd.items || []).length) {
      // Some queries come back empty with type=video,playlist (or in the Music category); retry as plain video search.
      sp.set('type', 'video');
      sp.delete('videoCategoryId');
      sr = await fetch('https://www.googleapis.com/youtube/v3/search?' + sp);
      if (sr.ok) tally.calls++;
      sd = await sr.json().catch(() => ({}));
      if (!sr.ok) return ytFail(sd, sr.status, tally);
    }
    pages++;
    if (totalResults == null) totalResults = sd.pageInfo?.totalResults ?? null;

    const searchItems = sd.items || [];
    rawItems += searchItems.length;
    const videoIds = searchItems.filter((i) => i.id?.kind === 'youtube#video').map((i) => i.id.videoId).filter(Boolean);

    let byId = new Map();
    if (videoIds.length) {
      const vp = new URLSearchParams({
        part: 'contentDetails,statistics,status,snippet,player',
        id: videoIds.join(','),
        ...EMBED_SIZE,
        key: env.YT_API_KEY,
      });
      const vr = await fetch('https://www.googleapis.com/youtube/v3/videos?' + vp);
      const vd = await vr.json().catch(() => ({}));
      if (!vr.ok) {
        if (pages === 1) return ytFail(vd, vr.status, tally);
        break;
      }
      byId = new Map((vd.items || []).map((v) => [v.id, v]));
    }

    // Walk the items in the order YouTube ranked them, so playlists stay interleaved with videos.
    for (const i of searchItems) {
      if (i.id?.kind === 'youtube#playlist') {
        const playlistId = i.id.playlistId;
        if (!playlistId || seen.has(playlistId)) continue;
        seen.add(playlistId);
        results.push({
          kind: 'playlist',
          id: playlistId,
          title: clean(i.snippet?.title),
          channel: clean(i.snippet?.channelTitle, 100),
          thumbnail: i.snippet?.thumbnails?.high?.url || i.snippet?.thumbnails?.medium?.url || null,
          in_library: false,
        });
        visible++;
      } else if (i.id?.kind === 'youtube#video') {
        const id = i.id.videoId;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const v = byId.get(id);
        // videos.list can omit an item (private/region/deleted). Still show what search gave us.
        const sn = v?.snippet || i.snippet || {};
        const duration = parseISODuration(v?.contentDetails?.duration);
        if (v && duration < minSeconds) continue;
        const vertical = isVertical(v);
        if (vertical) verticalCount++;
        if (!vertical || music) visible++;   // songs: a portrait upload is still a song, no extra page for it
        results.push({
          kind: 'video',
          id,
          title: clean(sn.title),
          channel: clean(sn.channelTitle, 100),
          duration,
          views: Number(v?.statistics?.viewCount) || 0,
          year: (sn.publishedAt || '').slice(0, 4),
          thumbnail: sn.thumbnails?.high?.url || sn.thumbnails?.medium?.url || null,
          in_library: inLib.has(id),
          embeddable: v ? v.status?.embeddable !== false : true,
          live: sn.liveBroadcastContent === 'live',
          vertical,
        });
      }
    }

    if (!sd.nextPageToken) break;
    sp.set('pageToken', sd.nextPageToken);
  }

  // The counters are bookkeeping. If KV refuses the write (free plan: 1000 writes/day), the search
  // itself already succeeded, so do not throw it away.
  try { await bump(env, 'search'); } catch { /* counter not saved */ }
  tally.ok = true;
  const debug = { q, pages, search_items: rawItems, returned: results.length, visible, vertical: verticalCount, total_results: totalResults };
  const capsNow = await getCaps(env).catch(() => null);
  return json({ results, debug, caps: capsNow });
}
