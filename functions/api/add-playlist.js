import { clean, json, normTags, parseISODuration } from '../../lib/util.js';
import { EMBED_SIZE, isVertical } from '../../lib/vertical.js';
import { logStat } from '../../lib/stats.js';

// POST { playlistId, tags? }
// Fetches all videos in a YouTube playlist (up to 200), filters embeddable
// and not vertical (portrait); MIN_SECONDS is optional, then stores the playlist as a single folder object.
// Does NOT add videos to the main library — they live inside the playlist.
// Returns { added, skipped, total, playlist }
export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  const playlistId = (body.playlistId || '').trim();
  if (!playlistId) return json({ error: 'playlistId is required.' }, 400);
  if (!env.YT_API_KEY) return json({ error: 'YT_API_KEY is not configured on the server.' }, 500);

  const minSeconds = Number.isFinite(parseInt(env.MIN_SECONDS, 10)) ? parseInt(env.MIN_SECONDS, 10) : 0;
  const tags = normTags(body.tags);

  // Check if playlist already exists
  const playlists = (await env.YT.get('playlists', 'json')) || [];
  if (playlists.some((p) => p.id === playlistId)) {
    return json({ error: 'That playlist is already in your library.', duplicate: true }, 409);
  }

  // --- Step 1: Get playlist metadata ---
  const plMeta = new URLSearchParams({ part: 'snippet', id: playlistId, key: env.YT_API_KEY });
  const plRes = await fetch('https://www.googleapis.com/youtube/v3/playlists?' + plMeta);
  const plData = await plRes.json().catch(() => ({}));
  if (!plRes.ok) return json({ error: `YouTube API: ${plData?.error?.message || plRes.status}` }, 502);
  const plSnippet = plData.items?.[0]?.snippet;
  if (!plSnippet) return json({ error: 'Playlist not found or is private.' }, 404);

  // --- Step 2: Collect all videoIds from playlistItems (paginated, max 200) ---
  const videoIds = [];
  let pageToken = undefined;
  do {
    const pp = new URLSearchParams({ part: 'contentDetails', playlistId, maxResults: '50', key: env.YT_API_KEY });
    if (pageToken) pp.set('pageToken', pageToken);
    const pr = await fetch('https://www.googleapis.com/youtube/v3/playlistItems?' + pp);
    const pd = await pr.json().catch(() => ({}));
    if (!pr.ok) return json({ error: `YouTube API: ${pd?.error?.message || pr.status}` }, 502);
    for (const item of pd.items || []) {
      const vid = item.contentDetails?.videoId;
      if (vid) videoIds.push(vid);
      if (videoIds.length >= 200) break;
    }
    pageToken = videoIds.length < 200 ? pd.nextPageToken : undefined;
  } while (pageToken);

  if (!videoIds.length) return json({ error: 'No videos found in that playlist.' }, 404);

  // --- Step 3: Fetch video metadata in batches of 50 ---
  const metaMap = new Map();
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    const vp = new URLSearchParams({ part: 'contentDetails,statistics,status,snippet,player', id: batch.join(','), ...EMBED_SIZE, key: env.YT_API_KEY });
    const vr = await fetch('https://www.googleapis.com/youtube/v3/videos?' + vp);
    const vd = await vr.json().catch(() => ({}));
    if (!vr.ok) return json({ error: `YouTube API: ${vd?.error?.message || vr.status}` }, 502);
    for (const v of vd.items || []) metaMap.set(v.id, v);
  }

  // --- Step 4: Build filtered video list ---
  let skipped = 0;
  const videos = [];
  for (const id of videoIds) {
    const v = metaMap.get(id);
    if (!v) { skipped++; continue; }
    if (v.status?.embeddable === false || v.snippet?.liveBroadcastContent === 'live') { skipped++; continue; }
    const duration = parseISODuration(v.contentDetails?.duration);
    if (isVertical(v) || duration < minSeconds) { skipped++; continue; }
    videos.push({
      id,
      title: clean(v.snippet?.title) || id,
      channel: clean(v.snippet?.channelTitle, 100),
      duration,
      views: Number(v.statistics?.viewCount) || 0,
      year: (v.snippet?.publishedAt || '').slice(0, 4),
      thumbnail: v.snippet?.thumbnails?.high?.url || v.snippet?.thumbnails?.medium?.url || null,
    });
  }

  if (!videos.length) return json({ error: 'No embeddable videos long enough were found in this playlist.' }, 422);

  // --- Step 5: Store as a playlist folder ---
  const playlist = {
    id: playlistId,
    title: clean(plSnippet.title) || playlistId,
    channel: clean(plSnippet.channelTitle, 100),
    thumbnail: plSnippet.thumbnails?.high?.url || plSnippet.thumbnails?.medium?.url || null,
    tags,
    added: Date.now(),
    videos,
  };
  playlists.unshift(playlist);
  await env.YT.put('playlists', JSON.stringify(playlists));
  await logStat(env, { a: videos.length });

  return json({ added: videos.length, skipped, total: videoIds.length, playlist });
}
