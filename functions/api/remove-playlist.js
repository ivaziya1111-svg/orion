import { json } from '../../lib/util.js';

// POST { playlistId }
export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }
  const { playlistId } = body;
  if (!playlistId) return json({ error: 'playlistId is required.' }, 400);

  const playlists = (await env.YT.get('playlists', 'json')) || [];
  const filtered = playlists.filter((p) => p.id !== playlistId);
  if (filtered.length === playlists.length) return json({ error: 'Playlist not found.' }, 404);
  await env.YT.put('playlists', JSON.stringify(filtered));
  return json({ ok: true });
}
