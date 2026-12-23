// Usage stats for the Stats page. One KV key, 'stats':
//   { since: 'YYYY-MM-DD', days: { 'YYYY-MM-DD': { w, s, a, f } }, totals: { w, s, a, f } }
//   w = seconds actually played, s = searches, a = videos added, f = videos finished
// "Day" is the user's local day: STATS_TZ_OFFSET_MIN (minutes east of UTC, default 330 = IST).
// Logging must never break the feature it rides on, so callers use logStat(), which swallows errors.

const KEEP_DAYS = 180;
const FIELDS = ['w', 's', 'a', 'f'];

export function dayKey(env, ms = Date.now()) {
  const off = Number.isFinite(parseInt(env.STATS_TZ_OFFSET_MIN, 10)) ? parseInt(env.STATS_TZ_OFFSET_MIN, 10) : 330;
  return new Date(ms + off * 60000).toISOString().slice(0, 10);
}

// YouTube's daily quota resets at midnight Pacific time (DST-aware), so its calls are counted per
// Pacific day, separately from the local-day stats above.
export const ptDay = (ms = Date.now()) =>
  new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });          // YYYY-MM-DD

export function nextPtMidnight(ms = Date.now()) {
  const today = ptDay(ms);
  let lo = ms, hi = ms + 26 * 3600000;                       // the Pacific date has changed by hi, not yet at lo
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (ptDay(mid) === today) lo = mid; else hi = mid;
  }
  return Math.round(hi / 60000) * 60000;                     // the boundary is on a whole minute
}

export const ytLimit = (env) => (Number.isFinite(parseInt(env.YT_SEARCH_LIMIT, 10)) ? parseInt(env.YT_SEARCH_LIMIT, 10) : 100);

export async function loadStats(env) {
  const s = (await env.YT.get('stats', 'json')) || {};
  return {
    since: s.since || dayKey(env),
    days: s.days || {},
    totals: { w: 0, s: 0, a: 0, f: 0, ...(s.totals || {}) },
    yt: s.yt || {},
  };
}

// delta: e.g. { s: 1 } or { w: 340, f: 1 }
export async function addStats(env, delta) {
  const st = await loadStats(env);
  const day = (st.days[dayKey(env)] ||= { w: 0, s: 0, a: 0, f: 0 });
  for (const k of FIELDS) {
    const n = Math.floor(Number(delta[k]) || 0);
    if (n > 0) { day[k] = (day[k] || 0) + n; st.totals[k] += n; }
  }
  // delta.y = search.list calls just made; delta.ySpent = YouTube said the daily quota is gone
  const yd = ptDay();
  const y = Math.floor(Number(delta.y) || 0);
  if (y > 0) st.yt[yd] = (st.yt[yd] || 0) + y;
  if (delta.ySpent) st.yt[yd] = Math.max(st.yt[yd] || 0, ytLimit(env));
  for (const k of Object.keys(st.yt).sort().slice(0, -14)) delete st.yt[k];
  const keys = Object.keys(st.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete st.days[k];
  await env.YT.put('stats', JSON.stringify(st));
}

export async function logStat(env, delta) {
  try { await addStats(env, delta); } catch { /* stats are best-effort */ }
}
