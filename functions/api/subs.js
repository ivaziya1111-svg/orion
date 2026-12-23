import { ID_RE, json } from '../../lib/util.js';
import { fetchPlayer } from './stream.js';

// GET /api/subs?id=VIDEO_ID  ->  { tracks: [{ lang, label, auto, base }], board }
// `board` describes YouTube's seek-preview storyboard (sprite sheets of tiny frames), or null:
//   { urls: [sheet jpg urls], w, h, cols, rows, count, interval }   (interval in seconds, 0 = unknown)
// The list of subtitle tracks YouTube has for a video. `base` is a signed timedtext URL; the page
// fetches the actual cues through /api/captions?url=<base>&fmt=json3 (that route adds the auth the
// browser can't put on a <track> element) and draws them itself, outside the cropped YouTube iframe.
// playerStoryboardSpecRenderer.spec = "baseUrl|level0|level1|..." where a level is
// "w#h#count#cols#rows#intervalMs#name#sigh". Use the largest level (the last one).
function parseBoard(spec) {
  try {
    const parts = String(spec || '').split('|');
    if (parts.length < 2) return null;
    const level = parts.length - 2;
    const [w, h, count, cols, rows, ms, name, sigh] = parts[level + 1].split('#');
    const W = +w, H = +h, N = +count, C = +cols, R = +rows;
    if (!(W > 0 && H > 0 && N > 0 && C > 0 && R > 0)) return null;
    const sheets = Math.ceil(N / (C * R));
    const urls = [];
    for (let i = 0; i < sheets; i++) {
      urls.push(parts[0].replace('$L', level).replace('$N', name.replace('$M', i)) + '&sigh=' + encodeURIComponent(sigh));
    }
    return { urls, w: W, h: H, cols: C, rows: R, count: N, interval: (+ms || 0) / 1000 };
  } catch {
    return null;
  }
}

export async function onRequestGet({ request }) {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID_RE.test(id)) return json({ error: 'Invalid video ID.' }, 400);

  const data = await fetchPlayer(id).catch(() => null);
  const raw = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  const tracks = raw
    .filter((c) => c.baseUrl)
    .map((c) => ({
      lang: c.languageCode,
      label: c.name?.simpleText || c.name?.runs?.map((r) => r.text).join('') || c.languageCode,
      auto: c.kind === 'asr',
      base: c.baseUrl,
    }))
    // manual subtitles before auto-generated ones
    .sort((a, b) => Number(a.auto) - Number(b.auto));

  const board = parseBoard(data?.storyboards?.playerStoryboardSpecRenderer?.spec);
  return json({ tracks, board });
}
