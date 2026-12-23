import { ID_RE, json } from '../../lib/util.js';

export async function onRequestPost({ request, env }) {
  const { id } = await request.json().catch(() => ({}));
  if (!ID_RE.test(id || '')) return json({ error: 'Bad id.' }, 400);

  const [videos, progress] = await Promise.all([
    env.YT.get('videos', 'json'),
    env.YT.get('progress', 'json'),
  ]);
  const next = (videos || []).filter((v) => v.id !== id);
  await env.YT.put('videos', JSON.stringify(next));
  if (progress && progress[id]) {
    delete progress[id];
    await env.YT.put('progress', JSON.stringify(progress));
  }
  return json({ ok: true });
}
