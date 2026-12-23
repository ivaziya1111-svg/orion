import { json } from '../../lib/util.js';

// GET -> today's Workers KV usage for the whole Cloudflare account, read from Cloudflare's
// GraphQL Analytics API (a Worker cannot see its own KV usage). Needs two Pages env vars:
//   CF_ACCOUNT_ID  your account id (dashboard sidebar / URL)
//   CF_API_TOKEN   an API token with  Account > Account Analytics > Read  (add as a Secret)
// The free-plan KV limits are per account per UTC day and reset at 00:00 UTC, so "today" here
// is the UTC date, not your local one. Analytics can lag the real count by a few minutes.
const LIMITS = { write: 1000, read: 100000, delete: 1000, list: 1000 };

const QUERY = `query KvOps($accountTag: string!, $start: Date, $end: Date) {
  viewer { accounts(filter: { accountTag: $accountTag }) {
    kvOperationsAdaptiveGroups(filter: { date_geq: $start, date_leq: $end }, limit: 10000) {
      sum { requests }
      dimensions { actionType date }
    }
  } }
}`;

export async function onRequestGet({ env }) {
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) return json({ configured: false });

  const today = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);

  let res, body;
  try {
    res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + env.CF_API_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { accountTag: env.CF_ACCOUNT_ID, start, end: today } }),
    });
    body = await res.json();
  } catch (e) {
    return json({ configured: true, error: 'Could not reach Cloudflare: ' + e.message });
  }
  if (!res.ok || body.errors?.length) {
    const msg = body?.errors?.[0]?.message || `HTTP ${res.status}`;
    return json({ configured: true, error: msg });
  }

  const rows = body?.data?.viewer?.accounts?.[0]?.kvOperationsAdaptiveGroups || [];
  const byDay = {};                                   // { 'YYYY-MM-DD': { write, read, delete, list } }
  for (const r of rows) {
    const { actionType: a, date: d } = r.dimensions || {};
    if (!(a in LIMITS)) continue;
    const day = (byDay[d] ||= { write: 0, read: 0, delete: 0, list: 0 });
    day[a] += r.sum?.requests || 0;
  }
  const todayOps = byDay[today] || { write: 0, read: 0, delete: 0, list: 0 };
  return json({ configured: true, date: today, today: todayOps, limits: LIMITS, byDay });
}
