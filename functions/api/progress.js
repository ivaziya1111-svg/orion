import { ID_RE, json } from '../../lib/util.js';

// POST { id, t, d, done } -> stores resume position. Called sparingly by the client
// (KV's free tier allows ~1000 writes/day).
export async function onRequestPost({ request, env }) {
  const b = await request.json().catch(() => ({}));
  if (!ID_RE.test(b.id || '')) return json({ error: 'Bad id.' }, 400);

  const t = Number(b.t);
  const d = Number(b.d);
  if (!Number.isFinite(t) || t < 0) return json({ error: 'Bad position.' }, 400);

  const videos = (await env.YT.get('videos', 'json')) || [];
  if (!videos.some((v) => v.id === b.id)) return json({ error: 'Not in library.' }, 404);

  const progress = (await env.YT.get('progress', 'json')) || {};
  progress[b.id] = {
    t: Math.floor(t),
    d: Number.isFinite(d) && d > 0 ? Math.floor(d) : progress[b.id]?.d || 0,
    done: !!b.done,
    at: Date.now(),
  };
  await env.YT.put('progress', JSON.stringify(progress));
  return json({ ok: true });
}
