import { json } from '../../lib/util.js';
import { addStats, dayKey, loadStats, nextPtMidnight, ptDay, ytLimit } from '../../lib/stats.js';

// GET  -> { today, since, days, totals }
// POST { w, f } -> adds watched seconds / finished videos to today. Called by the client in
//                  batches (roughly every 5 min of playback and when you leave the player),
//                  so KV writes stay far under the free-tier daily limit.
export async function onRequestGet({ env }) {
  const st = await loadStats(env);
  return json({
    today: dayKey(env), since: st.since, days: st.days, totals: st.totals,
    // YouTube search.list calls made through Orion today (Pacific day) vs the key's daily cap
    yt: { used: st.yt[ptDay()] || 0, limit: ytLimit(env), resetsAt: nextPtMidnight() },
  });
}

export async function onRequestPost({ request, env }) {
  const b = await request.json().catch(() => ({}));
  const w = Math.min(12 * 3600, Math.max(0, Math.floor(Number(b.w) || 0)));
  const f = Math.min(50, Math.max(0, Math.floor(Number(b.f) || 0)));
  if (w || f) await addStats(env, { w, f });
  return json({ ok: true });
}
