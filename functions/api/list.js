import { json } from '../../lib/util.js';

export async function onRequestGet({ env }) {
  const [videos, playlists, progress] = await Promise.all([
    env.YT.get('videos', 'json'),
    env.YT.get('playlists', 'json'),
    env.YT.get('progress', 'json'),
  ]);
  return json({ videos: videos || [], playlists: playlists || [], progress: progress || {} });
}
