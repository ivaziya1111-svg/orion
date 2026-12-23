import { extractId, json } from '../../lib/util.js';

// GET /api/aspect?id=VIDEO_ID  ->  { ratio: 1.777 }  (width / height of the video, from YouTube oEmbed)
export async function onRequestGet({ request }) {
  const id = extractId(new URL(request.url).searchParams.get('id'));
  if (!id) return json({ error: 'bad id' }, 400);
  try {
    const url = 'https://www.youtube.com/oembed?format=json&url=' +
      encodeURIComponent('https://www.youtube.com/watch?v=' + id);
    const r = await fetch(url, { cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!r.ok) return json({ ratio: null });
    const d = await r.json();
    const ratio = d.width && d.height ? d.width / d.height : null;
    return json({ ratio: ratio && ratio > 0.4 && ratio < 3 ? Math.round(ratio * 1000) / 1000 : null });
  } catch {
    return json({ ratio: null });
  }
}
