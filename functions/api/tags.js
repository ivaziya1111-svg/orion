import { ID_RE, json, normTags } from '../../lib/util.js';

export async function onRequestPost({ request, env }) {
  const { id, tags } = await request.json().catch(() => ({}));
  if (!ID_RE.test(id || '')) return json({ error: 'Bad id.' }, 400);

  const videos = (await env.YT.get('videos', 'json')) || [];
  const v = videos.find((x) => x.id === id);
  if (!v) return json({ error: 'Not in library.' }, 404);

  v.tags = normTags(tags);
  await env.YT.put('videos', JSON.stringify(videos));
  return json({ video: v });
}
