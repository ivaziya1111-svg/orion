// Server-side Shorts detection. The YouTube Data API has no "is short" flag, so we ask YouTube itself:
// GET/HEAD youtube.com/shorts/<id> answers 200 for a real Short and redirects (303) to /watch for a normal
// video. That is exact, so a regular 45-second clip is kept and only true Shorts are dropped.
//
// Shorts are at most 3 minutes, so only videos at or under that length are even checked.
// `limit` caps the number of lookups per request (Cloudflare limits subrequests per invocation);
// anything past the cap is let through rather than guessed at.

export const SHORTS_MAX_SECONDS = 180;

async function isShortId(id) {
  try {
    const r = await fetch(`https://www.youtube.com/shorts/${id}`, { method: 'HEAD', redirect: 'manual' });
    return r.status === 200;
  } catch {
    return false; // fail open: never hide a video because the check itself failed
  }
}

// items: [{ id, duration }]  ->  Set of ids that are Shorts
export async function findShorts(items, limit = 30) {
  const candidates = items
    .filter((v) => v.duration > 0 && v.duration <= SHORTS_MAX_SECONDS)
    .slice(0, limit);
  const flags = await Promise.all(candidates.map((v) => isShortId(v.id)));
  return new Set(candidates.filter((_, i) => flags[i]).map((v) => v.id));
}
