import { ID_RE, clean, json } from '../../lib/util.js';

// Your saved music, kept apart from the video library under the KV key "music" (newest first).
// GET                                  -> { tracks }
// POST { action: 'add', id, title, channel?, duration? } -> { track, tracks }
// POST { action: 'remove', id }        -> { tracks }
// Not counted against the daily add cap: saving a song is not adding to the watch queue.
const KEY = 'music';
const MAX = 2000;

export async function onRequestGet({ env }) {
  return json({ tracks: (await env.YT.get(KEY, 'json')) || [] });
}

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'Invalid JSON.' }, 400);
  const id = String(body.id || '');
  if (!ID_RE.test(id)) return json({ error: 'Bad id.' }, 400);

  const tracks = (await env.YT.get(KEY, 'json')) || [];

  if (body.action === 'remove') {
    const next = tracks.filter((t) => t.id !== id);
    if (next.length !== tracks.length) await env.YT.put(KEY, JSON.stringify(next));
    return json({ tracks: next });
  }

  if (body.action === 'add') {
    const have = tracks.find((t) => t.id === id);
    if (have) return json({ track: have, tracks, duplicate: true });
    if (tracks.length >= MAX) return json({ error: `Your music list is full (${MAX} songs).` }, 422);
    const track = {
      id,
      title: clean(body.title) || id,
      channel: clean(body.channel, 100),
      duration: Math.max(0, Math.floor(Number(body.duration) || 0)),
      added: Date.now(),
    };
    tracks.unshift(track);
    await env.YT.put(KEY, JSON.stringify(tracks));
    return json({ track, tracks });
  }

  return json({ error: 'Unknown action.' }, 400);
}
