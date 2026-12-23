import { json } from '../../lib/util.js';

/**
 * GET /api/stream?id=VIDEO_ID
 *
 * Fetches raw stream data from YouTube's internal player API using the
 * iOS client. This client:
 *   - Returns an HLS manifest URL covering 144p–2160p with ABR switching
 *   - Returns direct adaptive stream URLs (video-only + audio-only MP4/WebM)
 *   - Does NOT use signatureCipher — all URLs are ready to use
 *   - Returns caption track metadata
 *
 * Response:
 *   {
 *     hls: "https://manifest.googlevideo.com/...",   // primary: full HLS
 *     formats: [...],     // fallback: individual muxed mp4 streams (up to 360p)
 *     captions: [...]
 *   }
 */

const YT_PLAYER_URL = 'https://www.youtube.com/youtubei/v1/player';

// IOS client — the most reliable client for getting direct stream URLs
// and HLS manifest in 2024-2025. Returns direct URLs without cipher.
// Matches what Invidious uses for its IOS client type.
const IOS_VERSION = '20.11.6';
const IOS_CLIENT = {
  clientName: 'IOS',
  clientVersion: IOS_VERSION,
  deviceMake: 'Apple',
  deviceModel: 'iPhone16,2',
  osName: 'iPhone',
  osVersion: '18.5.0.22F76',
  hl: 'en',
  gl: 'US',
  utcOffsetMinutes: 0,
};
const IOS_UA = `com.google.ios.youtube/${IOS_VERSION} (iPhone16,2; U; CPU iOS 18_5 like Mac OS X;)`;

// ANDROID client — fallback if IOS fails. Returns fewer formats but reliable.
const ANDROID_VERSION = '21.29.366';
const ANDROID_CLIENT = {
  clientName: 'ANDROID',
  clientVersion: ANDROID_VERSION,
  androidSdkVersion: 33,
  hl: 'en',
  gl: 'US',
  utcOffsetMinutes: 0,
};
const ANDROID_UA = `com.google.android.youtube/${ANDROID_VERSION} (Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip`;

async function callPlayerAPI(videoId, clientContext, userAgent, clientNameId) {
  const res = await fetch(YT_PLAYER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': userAgent,
      'X-Youtube-Client-Name': String(clientNameId),
      'X-Youtube-Client-Version': clientContext.clientVersion,
      'Origin': 'https://www.youtube.com',
      'Referer': 'https://www.youtube.com/',
    },
    body: JSON.stringify({
      context: { client: clientContext },
      videoId,
    }),
  });

  if (!res.ok) return null;

  let data;
  try { data = await res.json(); } catch { return null; }

  if (data?.playabilityStatus?.status !== 'OK') return null;
  if (!data?.streamingData) return null;

  return data;
}

// Try the IOS client first, fall back to ANDROID. Shared with /api/subs.
export async function fetchPlayer(id) {
  return (
    (await callPlayerAPI(id, IOS_CLIENT, IOS_UA, 5).catch(() => null)) ||
    (await callPlayerAPI(id, ANDROID_CLIENT, ANDROID_UA, 3).catch(() => null))
  );
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const id = url.searchParams.get('id');

  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
    return json({ error: 'Invalid video ID.' }, 400);
  }

  const ytData = await fetchPlayer(id);

  if (!ytData) {
    return json({
      error: 'Could not get stream data. The video may be private, age-restricted, or unavailable in your region.',
    }, 404);
  }

  const streaming = ytData.streamingData;

  // ── Primary source: HLS manifest ──────────────────────────────────────
  // The IOS client returns a single HLS manifest URL that Video.js VHS
  // can play with full ABR quality switching (144p → 2160p).
  const hlsManifest = streaming.hlsManifestUrl || null;

  // ── Fallback source: muxed MP4 formats ────────────────────────────────
  // These are combined video+audio streams (up to ~360p usually),
  // used if HLS is not available or as quality-selector options.
  const formats = (streaming.formats || [])
    .filter((f) => f.url)
    .map((f) => ({
      itag: f.itag,
      url: f.url,
      mimeType: f.mimeType,
      qualityLabel: f.qualityLabel || (f.height ? `${f.height}p` : 'SD'),
      height: f.height || 0,
      fps: f.fps || 30,
    }))
    .sort((a, b) => b.height - a.height);

  // If neither HLS nor muxed formats are available, we can't play
  if (!hlsManifest && formats.length === 0) {
    return json({ error: 'No playable streams found. The video may be restricted.' }, 404);
  }

  // ── Captions ─────────────────────────────────────────────────────────
  const rawCaptions = ytData.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  const captions = rawCaptions.map((c) => ({
    // Proxy through our captions endpoint so the browser never touches YouTube
    src: '/api/captions?url=' + encodeURIComponent((c.baseUrl || '') + '&fmt=vtt'),
    label: c.name?.simpleText || c.name?.runs?.[0]?.text || c.languageCode,
    srclang: c.languageCode,
    kind: 'subtitles',
    default: !!c.isDefault,
  }));

  return json({ hls: hlsManifest, formats, captions });
}
