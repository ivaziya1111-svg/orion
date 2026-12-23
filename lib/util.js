// Shared helpers for the Pages Functions.

export const ID_RE = /^[A-Za-z0-9_-]{11}$/;

export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-max-age': '86400',
};

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

/** Accepts a bare 11-char id or a youtube.com / youtu.be link. Shorts are rejected on purpose. */
export function extractId(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (ID_RE.test(s)) return s;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0];
      return ID_RE.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (v && ID_RE.test(v)) return v;
      const m = u.pathname.match(/^\/(?:embed|live|v)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {
    /* not a URL */
  }
  return null;
}

export const clean = (x, max = 200) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function normTags(tags) {
  if (!Array.isArray(tags)) return [];
  const out = [];
  for (const t of tags) {
    const v = clean(t, 24).toLowerCase();
    if (v && !out.includes(v)) out.push(v);
    if (out.length >= 5) break;
  }
  return out;
}

// ---------- daily caps (per local day, stored in KV) ----------

export function dayKey(env) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: env.TZ_NAME || 'Asia/Kolkata' }).format(new Date());
}

const num = (v, d) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);

export async function getCaps(env) {
  const day = dayKey(env);
  const addCap = num(env.DAILY_ADD_CAP, 5);
  const searchCap = num(env.DAILY_SEARCH_CAP, 15);
  const [a, s] = await Promise.all([env.YT.get(`cnt:add:${day}`), env.YT.get(`cnt:search:${day}`)]);
  return {
    add_cap: addCap,
    search_cap: searchCap,
    adds_left: Math.max(0, addCap - num(a, 0)),
    searches_left: Math.max(0, searchCap - num(s, 0)),
  };
}

export async function bump(env, kind) {
  const key = `cnt:${kind}:${dayKey(env)}`;
  const n = num(await env.YT.get(key), 0) + 1;
  await env.YT.put(key, String(n), { expirationTtl: 172800 });
}

// ---------- auth ----------

export async function safeEqual(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const xa = new Uint8Array(x);
  const ya = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < xa.length; i++) diff |= xa[i] ^ ya[i];
  return diff === 0;
}

export function parseISODuration(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!m) return 0;
  const [, d, h, mi, s] = m.map((x) => parseInt(x || '0', 10));
  return d * 86400 + h * 3600 + mi * 60 + s;
}
