import { getCaps, json } from '../../lib/util.js';

export async function onRequestGet({ env }) {
  const videos = (await env.YT.get('videos', 'json')) || [];
  return json({ ok: true, count: videos.length, caps: await getCaps(env) });
}
