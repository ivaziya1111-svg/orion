import { bump, clean, extractId, getCaps, json, normTags } from '../../lib/util.js';
import { logStat } from '../../lib/stats.js';

// POST { id | url, title?, channel?, duration?, tags? }
// Counts against the daily add cap. If title is missing (pasted link), YouTube's
// oEmbed endpoint is used, which also fails for videos that can't be embedded.
export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  const id = extractId(body.id || body.url);
  if (!id) {
    if (body.playlistId) {
      return json({ error: 'To add a playlist, use the /api/add-playlist endpoint.' }, 400);
    }
    return json({ error: 'Not a valid YouTube video link (Shorts are not accepted).' }, 400);
  }

  const videos = (await env.YT.get('videos', 'json')) || [];
  const caps = await getCaps(env);
  if (videos.some((v) => v.id === id)) return json({ error: 'Already in your library.', duplicate: true, caps }, 409);
  if (caps.adds_left <= 0) {
    return json({ error: `Daily add limit reached (${caps.add_cap}). Come back tomorrow.`, caps }, 429);
  }

  let title = clean(body.title);
  let channel = clean(body.channel, 100);
  const duration = Math.max(0, Math.floor(Number(body.duration) || 0));

  if (!title) {
    const o = await fetch(
      'https://www.youtube.com/oembed?format=json&url=' +
        encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)
    );
    if (!o.ok) return json({ error: "That video doesn't exist or can't be embedded." }, 422);
    const meta = await o.json();
    title = clean(meta.title);
    channel = clean(meta.author_name, 100);
  }

  const video = { id, title: title || id, channel, duration, tags: normTags(body.tags), added: Date.now() };
  videos.unshift(video);
  await env.YT.put('videos', JSON.stringify(videos));
  await bump(env, 'add');
  await logStat(env, { a: 1 });

  return json({ video, caps: await getCaps(env) });
}
