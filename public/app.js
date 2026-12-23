'use strict';

// ---------- tiny helpers ----------
const $app = document.getElementById('app');
const TOKEN_KEY = 'yt_token';
const FROM_KEY = 'yt_from';
const LOCAL_PROG = 'yt_progress_backup';

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function fmtDur(s) {
  s = Math.floor(s || 0);
  if (!s) return '';
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}

// ---------- icons ----------
const ICONS = {
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  circle: '<circle cx="12" cy="12" r="9"/>',
  list: '<path d="M4 6h11M4 11h11M4 16h6"/><path d="M15 14l6 3.5-6 3.5z" fill="currentColor" stroke="none"/>',
  tag: '<path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.2" fill="currentColor" stroke="none"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 13h9.2l.9-13"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
};
function ico(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  return t.content.firstChild;
}
// Orion's belt: three stars on a diagonal, the middle one lit
function markEl() {
  const t = document.createElement('template');
  t.innerHTML = '<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="6.5" cy="23.5" r="3"/><circle class="hot" cx="16" cy="16" r="3.9"/><circle cx="25.5" cy="8.5" r="3"/></svg>';
  return t.content.firstChild;
}
function fmtLeft(sec, long) {
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return long ? `${m} min left` : `${m}m left`;
  const hh = Math.floor(m / 60), mm = m % 60;
  return mm ? `${hh}h ${mm}m left` : `${hh}h left`;
}

// ---------- browser chrome colour (the app is always black) ----------
function paintThemeColor() {
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', '#080a18'));
}

const S = { videos: [], playlists: [], progress: {}, tag: null, q: '', showDone: false, addsLeft: null };

// ---------- BroadcastChannel — auto-refresh when extension adds a video or playlist ----------
const _bc = new BroadcastChannel('yt-curator');
_bc.onmessage = (e) => {
  if (e.data?.type === 'added') {
    loadAll().then(() => {
      if (/^(#\/?|#\/playlists)$/.test(location.hash)) route();
    });
  }
};

// ---------- api ----------
async function api(path, opts = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch('/api' + path, {
    ...opts,
    headers: {
      authorization: 'Bearer ' + token,
      ...(opts.body ? { 'content-type': 'application/json' } : {}),
    },
  });
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    showLogin('Incorrect password.');
    throw new Error('unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || 'HTTP ' + res.status);
    e.data = data;
    throw e;
  }
  return data;
}

function loadBackup() {
  try { return JSON.parse(localStorage.getItem(LOCAL_PROG) || '{}'); } catch { return {}; }
}
function saveBackup() {
  try { localStorage.setItem(LOCAL_PROG, JSON.stringify(S.progress)); } catch { /* ignore */ }
}

async function loadAll() {
  const data = await api('/list');
  S.videos = data.videos || [];
  S.playlists = data.playlists || [];
  const merged = { ...data.progress };
  const local = loadBackup(); // keep whichever copy is newer
  for (const [id, p] of Object.entries(local)) {
    if ((!merged[id] || (p.at || 0) > (merged[id].at || 0))) merged[id] = p;
  }
  S.progress = merged;
}

// ---------- login ----------
function showLogin(msg) {
  stopPlayer();
  if (window.Music) Music.lock();
  document.documentElement.classList.remove('theatre');
  document.documentElement.classList.add('locked');
  window.scrollTo(0, 0);
  // "Create new account" walks a newcomer through setting up their own Orion (setup.js)
  if (/^#\/setup/.test(location.hash) && window.Setup) { Setup.render($app); return; }
  const input = h('input', { type: 'password', placeholder: 'Enter password', autocomplete: 'current-password' });
  const go = () => {
    if (!input.value.trim()) return;
    localStorage.setItem(TOKEN_KEY, input.value.trim());
    boot();
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  $app.replaceChildren(
    h('div', { class: 'login' },
      markEl(),
      h('h1', {}, 'Orion'),
      h('div', { class: 'auth-tabs', role: 'tablist' },
        h('button', { type: 'button', role: 'tab', 'aria-selected': 'true', class: 'on' }, 'Log in'),
        h('button', { type: 'button', role: 'tab', 'aria-selected': 'false', onclick: () => { location.hash = '#/setup'; } }, 'Create new account')),
      h('p', { class: 'dim' }, 'Enter your password to unlock.'),
      input,
      h('button', { class: 'primary', onclick: go }, 'Unlock'),
      h('p', { class: 'msg err' }, msg || ''),
      h('p', { class: 'dim small login-new' }, 'New here? ', h('a', { href: '#/setup' }, 'Create your own Orion'), ', free, in about 10 minutes.'))
  );
  input.focus();
}

// ---------- library & helpers ----------
function statusOf(v) {
  const p = S.progress[v.id];
  if (p?.done) return 'done';
  if (p && p.t > 10) return 'progress';
  return 'new';
}

function visibleVideos() {
  const q = S.q.toLowerCase();
  return S.videos.filter((v) => {
    if (S.filter !== 'all' && statusOf(v) !== S.filter) return false;
    if (S.tag && !(v.tags || []).includes(S.tag)) return false;
    if (q && !(`${v.title} ${v.channel} ${(v.tags || []).join(' ')}`.toLowerCase().includes(q))) return false;
    return true;
  });
}

function visiblePlaylists() {
  const q = S.q.toLowerCase();
  return S.playlists.filter((p) => {
    if (S.tag && !(p.tags || []).includes(S.tag)) return false;
    if (q && !(`${p.title} ${p.channel} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q))) return false;
    return true;
  });
}

function chanHref(v) { return '#/channel/v~' + v.id; }
function chanLink(v) {
  if (!v.channel) return null;
  return h('a', { class: 'chan', href: chanHref(v), onclick: (e) => e.stopPropagation() }, v.channel);
}
function activate(open) {
  return (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); };
}
const thumbOf = (v) => v.thumbnail || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;

function tagList(tags) {
  return (tags || []).length ? h('div', { class: 'tags' }, tags.map((t) => h('span', { class: 'tag' }, '#' + t))) : null;
}

// One video as a row. `lead` makes it the big "pick this up again" row.
function item(v, { lead } = {}) {
  const p = S.progress[v.id];
  const total = (p && p.d) || v.duration || 0;
  const pct = p && p.d ? Math.min(100, (p.t / p.d) * 100) : 0;
  const status = statusOf(v);
  const done = status === 'done';
  const open = () => { location.hash = '#/watch/' + v.id; };
  let note = '', noteCls = '';
  if (status === 'progress' && total) { note = fmtLeft(total - p.t, true); noteCls = 'left'; }
  else if (done) note = 'Watched';
  else if (v.duration) note = fmtDur(v.duration);
  return h('div', { class: 'item' + (done ? ' is-done' : '') + (lead ? ' lead' : ''), tabindex: '0', role: 'link', onclick: open, onkeydown: activate(open) },
    h('div', { class: 'thumb' },
      h('img', { src: thumbOf(v), loading: 'lazy', alt: '' }),
      pct > 0 && !done ? h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })) : null),
    h('div', { class: 'item-body' },
      h('h3', {}, v.title),
      h('div', { class: 'item-meta' }, chanLink(v), note ? h('span', { class: noteCls }, note) : null),
      lead ? null : tagList(v.tags)),
    lead ? h('button', { class: 'primary', type: 'button', tabindex: '-1' }, ico('play'), 'Resume') : null);
}

function playlistItem(p) {
  const vids = p.videos || [];
  const watched = vids.filter((x) => S.progress[x.id]?.done).length;
  const first = vids[0];
  const src = p.thumbnail || (first ? thumbOf(first) : '');
  const open = () => { location.hash = '#/playlist/' + p.id; };
  return h('div', { class: 'item', tabindex: '0', role: 'link', onclick: open, onkeydown: activate(open) },
    h('div', { class: 'stackwrap' },
      h('div', { class: 'thumb' },
        src ? h('img', { src, loading: 'lazy', alt: '' }) : null,
        h('span', { class: 'dur' }, ico('list'), vids.length))),
    h('div', { class: 'item-body' },
      h('h3', {}, p.title),
      h('div', { class: 'item-meta' },
        p.channel ? h('span', {}, p.channel) : null,
        h('span', { class: watched && watched < vids.length ? 'left' : '' }, watched === vids.length && vids.length ? 'All watched' : `${watched} of ${vids.length} watched`)),
      tagList(p.tags)));
}

function endMark(text) { return h('div', { class: 'end' }, markEl(), text); }

function matches(v) {
  const q = S.q.toLowerCase();
  if (S.tag && !(v.tags || []).includes(S.tag)) return false;
  if (q && !(`${v.title} ${v.channel} ${(v.tags || []).join(' ')}`.toLowerCase().includes(q))) return false;
  return true;
}

// Videos you started and have not finished, most recent first (playlist videos included).
function inProgressList() {
  return Object.entries(S.progress)
    .filter(([id, p]) => p && !p.done && p.t > 10 && findVideo(id))
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
    .map(([id]) => findVideo(id));
}

function section(title, count, rows, extra) {
  return [h('div', { class: 'sec-head' }, h('h2', {}, title), h('span', { class: 'n' }, count), extra || null),
    h('div', { class: 'list' }, rows)];
}

function renderLibrary() {
  stopPlayer();
  document.title = 'Orion';

  if (!S.videos.length && !S.playlists.length) {
    $app.replaceChildren(
      h('div', { class: 'empty' }, 'Nothing here yet. Search above to add videos, or open Channels once you have some.'));
    return;
  }

  const filter = h('input', { class: 'filter', type: 'search', placeholder: 'Search video', value: S.q, 'aria-label': 'Search video' });
  filter.addEventListener('input', () => { S.q = filter.value; draw(); });
  // a lens that opens into the filter box; it folds back up when left empty
  const lens = h('button', { type: 'button', class: 'fs-lens', 'aria-label': 'Search video' }, svgIcon('', '', '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'));
  const fclear = h('button', { type: 'button', class: 'fs-clear', 'aria-label': 'Clear search' }, svgIcon('M6 6l12 12M18 6L6 18'));
  const fwrap = h('div', { class: 'fsearch' + (S.q ? ' open has-text' : '') }, lens, filter, fclear);
  filter.addEventListener('input', () => fwrap.classList.toggle('has-text', filter.value.length > 0));
  fclear.addEventListener('mousedown', (e) => e.preventDefault());          // keep focus in the box
  fclear.addEventListener('click', () => { filter.value = ''; S.q = ''; fwrap.classList.remove('has-text'); draw(); filter.focus(); });
  lens.addEventListener('click', () => { fwrap.classList.add('open'); filter.focus(); });
  filter.addEventListener('blur', () => { if (!filter.value) fwrap.classList.remove('open'); });
  filter.addEventListener('keydown', (e) => { if (e.key === 'Escape') { filter.value = ''; S.q = ''; draw(); filter.blur(); } });

  const allTags = [...new Set([...S.videos, ...S.playlists].flatMap((v) => v.tags || []))].sort();
  const tagRow = allTags.length
    ? h('div', { class: 'tagrow' }, allTags.map((t) =>
        h('button', { type: 'button', class: 'chip', 'aria-pressed': String(S.tag === t),
          onclick: () => { S.tag = S.tag === t ? null : t; renderLibrary(); } }, '#' + t)))
    : null;

  const body = h('div', { class: 'sections' });
  function draw() {
    const cont = inProgressList().filter(matches).slice(0, 4);
    const contIds = new Set(cont.map((v) => v.id));
    const next = S.videos.filter((v) => statusOf(v) === 'new' && matches(v));
    const done = S.videos.filter((v) => statusOf(v) === 'done' && matches(v));
    const out = [];
    if (cont.length) out.push(...section('Continue', cont.length, cont.map((v, i) => item(v, { lead: i === 0 }))));
    if (next.length) out.push(...section('Up next', next.length, next.map((v) => item(v))));
    if (done.length) {
      out.push(...section('Watched', done.length, S.showDone ? done.map((v) => item(v)) : [],
        h('button', { type: 'button', onclick: () => { S.showDone = !S.showDone; draw(); } }, S.showDone ? 'Hide' : 'Show')));
    }
    if (!out.length) out.push(h('div', { class: 'empty' }, S.q || S.tag ? 'Nothing matches.' : 'Nothing queued.'));
    else out.push(endMark(next.length || cont.length ? '' : ''));
    body.replaceChildren(...out);
  }

  $app.replaceChildren(
    h('div', { class: 'page-head' }, fwrap),
    ...(tagRow ? [tagRow] : []), body);
  draw();
}

// ---------- playlists index ----------
function renderPlaylists() {
  stopPlayer();
  document.title = 'Playlists · Orion';
  const n = S.playlists.length;
  $app.replaceChildren(
    n ? h('div', { class: 'list' }, S.playlists.map(playlistItem))
      : h('div', { class: 'empty' }, 'No playlists yet. In search results, use Add all on a playlist.'));
}

// ---------- stats ----------
// Awareness, not a scoreboard: no goals, no streaks, nothing to beat.
const fmtHM = (sec) => {
  sec = Math.round(sec || 0);
  if (sec <= 0) return '0m';
  if (sec < 60) return '<1m';
  const m = Math.round(sec / 60), hh = Math.floor(m / 60), mm = m % 60;
  return hh ? (mm ? `${hh}h ${mm}m` : `${hh}h`) : `${m}m`;
};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const sumDays = (list, key) => list.reduce((a, d) => a + (d?.[key] || 0), 0);

function statsRange(today, n) {       // oldest -> newest, ending today
  const base = new Date(today + 'T00:00:00Z');
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(base); d.setUTCDate(d.getUTCDate() - (n - 1 - i));
    return { key: d.toISOString().slice(0, 10), date: d };
  });
}

function statCell(label, value, sub) {
  return h('div', { class: 'stat' },
    h('div', { class: 'stat-label' }, label),
    h('div', { class: 'stat-value' }, value),
    sub ? h('div', { class: 'stat-sub' }, sub) : null);
}

function barChart(st, n) {
  const range = statsRange(st.today, n);
  const vals = range.map((r) => st.days[r.key]?.w || 0);
  const max = Math.max(3600, ...vals);          // never scale below 1h, so a quiet day does not look full
  const long = n > 7;
  const cols = range.map((r, i) => {
    const day = st.days[r.key] || {};
    const isToday = i === n - 1;
    const label = long
      ? ((n - 1 - i) % 5 === 0 ? String(r.date.getUTCDate()) : '')
      : r.date.toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' });
    const nice = r.date.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    return h('div', { class: 'bar-col' + (isToday ? ' today' : ''), title: `${nice}: ${fmtHM(day.w)} watched, ${plural(day.s || 0, 'search')}` },
      h('span', { class: 'bar-val' }, long && !isToday ? '' : (vals[i] ? fmtHM(vals[i]) : '')),
      h('div', { class: 'bar-track' }, h('i', { class: vals[i] ? '' : 'zero', style: `height:${vals[i] ? Math.max(3, (vals[i] / max) * 100) : 0}%` })),
      h('span', { class: 'bar-lab' }, label));
  });
  const total = vals.reduce((a, b) => a + b, 0);
  return h('div', { class: 'bars' + (long ? ' long' : ''), role: 'img', 'aria-label': `Watch time per day, last ${n} days, ${fmtHM(total)} in total` }, cols);
}

// YouTube Data API: this key may make 100 search.list calls a day (resets midnight Pacific)
function ytSection(yt) {
  if (!yt) return [];
  const pct = Math.min(100, (yt.used / yt.limit) * 100);
  const resets = new Date(yt.resetsAt).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
  const left = Math.max(0, yt.limit - yt.used);
  return [
    h('div', { class: 'sec-head' }, h('h2', {}, 'YouTube searches'), h('span', { class: 'n' }, 'API calls through Orion, daily cap')),
    h('div', { class: 'kv' },
      h('div', { class: 'kv-top' },
        h('span', { class: 'kv-num' }, String(yt.used)),
        h('span', { class: 'kv-of' }, ` / ${yt.limit} search calls today`)),
      h('div', { class: 'kvbar' + (pct >= 80 ? ' hot' : ''), role: 'img', 'aria-label': `${yt.used} of ${yt.limit} YouTube search calls used` },
        h('i', { style: `width:${pct}%` })),
      h('p', { class: 'dim small' },
        left ? `${left} left, resets at ${resets}. ` : `Limit reached. Searching works again at ${resets}. `,
        'A search is usually one call, sometimes two. Counted since this was added; if a search is refused, it jumps to the full limit.'))];
}

// Cloudflare KV writes against the free plan's 1000/day (account-wide, resets 00:00 UTC)
function kvSection(kv) {
  if (!kv) return [];
  const head = h('div', { class: 'sec-head' }, h('h2', {}, 'KV usage'), h('span', { class: 'n' }, 'Cloudflare free plan, whole account'));
  if (!kv.configured) {
    return [head, h('p', { class: 'dim small kv-note' },
      'Add CF_ACCOUNT_ID and CF_API_TOKEN (Account Analytics: Read) to the Pages project to show your daily KV writes here.')];
  }
  if (kv.error) return [head, h('p', { class: 'msg err' }, 'Cloudflare said: ' + kv.error)];

  const used = kv.today.write, limit = kv.limits.write;
  const pct = Math.min(100, (used / limit) * 100);
  const next = new Date(); next.setUTCHours(24, 0, 0, 0);               // next 00:00 UTC, shown in your local time
  const resets = next.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
  const hot = pct >= 80;
  const prev = new Date(kv.date + 'T00:00:00Z'); prev.setUTCDate(prev.getUTCDate() - 1);
  const yest = (kv.byDay || {})[prev.toISOString().slice(0, 10)];
  const fmt = (n) => n.toLocaleString('en');
  const others = [['read', 'Reads'], ['delete', 'Deletes'], ['list', 'Lists']].map(([k, label]) => {
    const p = (kv.today[k] / kv.limits[k]) * 100;
    return h('span', { class: p >= 50 ? 'kv-warn' : '' }, `${label} `, h('b', {}, fmt(kv.today[k])), ` / ${fmt(kv.limits[k])}`);
  });
  return [head, h('div', { class: 'kv' },
    h('div', { class: 'kv-top' },
      h('span', { class: 'kv-num' }, fmt(used)),
      h('span', { class: 'kv-of' }, ` / ${fmt(limit)} writes today`)),
    h('div', { class: 'kvbar' + (hot ? ' hot' : ''), role: 'img', 'aria-label': `${used} of ${limit} writes used` },
      h('i', { style: `width:${pct}%` })),
    h('div', { class: 'qlegend kv-ops' }, others),
    h('p', { class: 'dim small' },
      `${limit - used > 0 ? fmt(limit - used) + ' writes left' : 'Write limit reached'}, resets at ${resets} (00:00 UTC). `,
      yest ? `Yesterday: ${fmt(yest.write)} writes, ${fmt(yest.read)} reads. ` : '',
      'Counts every project on the account; Cloudflare can lag a few minutes.'))];
}

function queueHealth(st) {
  const seen = new Set(), all = [];
  for (const v of [...S.videos, ...S.playlists.flatMap((p) => p.videos || [])]) {
    if (!seen.has(v.id)) { seen.add(v.id); all.push(v); }
  }
  const c = { new: 0, progress: 0, done: 0 };
  for (const v of all) c[statusOf(v)]++;
  const total = all.length || 1;
  const segs = [['new', 'Up next', c.new], ['progress', 'In progress', c.progress], ['done', 'Watched', c.done]];

  const week = statsRange(st.today, 7).map((r) => st.days[r.key]);
  const a = sumDays(week, 'a'), f = sumDays(week, 'f');
  const net = a > f ? ` The queue grew by ${a - f}.` : f > a ? ` The queue shrank by ${f - a}.` : '';
  const flow = !a && !f ? 'Nothing added or finished in the last 7 days.'
    : `Added ${a}, finished ${f} in the last 7 days.${net}`;

  return h('div', { class: 'qh' },
    all.length
      ? h('div', { class: 'qbar', role: 'img', 'aria-label': segs.map(([, l, n]) => `${l} ${n}`).join(', ') },
          segs.map(([k, , n]) => n ? h('i', { class: 'q-' + k, style: `width:${(n / total) * 100}%` }) : null))
      : null,
    h('div', { class: 'qlegend' }, segs.map(([k, l, n]) =>
      h('span', {}, h('i', { class: 'dot q-' + k }), `${l} `, h('b', {}, n)))),
    h('p', { class: 'qflow dim' }, flow));
}

async function renderStats() {
  stopPlayer();
  document.title = 'Stats · Orion';
  $app.replaceChildren(
    h('div', { class: 'page-head' }, h('div', {},
      h('h1', { class: 'page-title' }, 'Stats'),
      h('div', { class: 'page-sub' }, 'A quiet look at how you use Orion.'))),
    h('div', { class: 'empty' }, 'Loading…'));

  let st, kv = null;
  try {
    await flushStats(true);                       // so today's number includes what is still pending
    [st, kv] = await Promise.all([api('/stats'), api('/kv-usage').catch(() => null)]);
  } catch (e) {
    if (location.hash !== '#/stats' || e.message === 'unauthorized') return;
    $app.replaceChildren(h('p', { class: 'msg err' }, 'Could not load stats: ' + e.message),
      h('button', { onclick: renderStats }, 'Retry'));
    return;
  }
  if (location.hash !== '#/stats') return;       // navigated away while loading

  const days = st.days || {};
  const week = statsRange(st.today, 7).map((r) => days[r.key]);
  const wToday = days[st.today]?.w || 0, wWeek = sumDays(week, 'w');
  const sToday = days[st.today]?.s || 0, sWeek = sumDays(week, 's');

  let range = 7;
  const chartBox = h('div', {});
  const chips = [7, 30].map((n) => h('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(n === range),
    onclick: () => { range = n; chips.forEach((b, i) => b.setAttribute('aria-pressed', String([7, 30][i] === n))); drawChart(); },
  }, `${n} days`));
  const drawChart = () => chartBox.replaceChildren(barChart({ today: st.today, days }, range));

  $app.replaceChildren(
    h('div', { class: 'page-head' }, h('div', {},
      h('h1', { class: 'page-title' }, 'Stats'),
      h('div', { class: 'page-sub' }, 'A quiet look at how you use Orion.'))),
    h('div', { class: 'stat-grid' },
      statCell('Watched today', fmtHM(wToday), `${fmtHM(wWeek / 7)} a day this week`),
      statCell('Last 7 days', fmtHM(wWeek), `${plural(sumDays(week, 'f'), 'video')} finished`),
      statCell('Searches today', String(sToday), `${sWeek} in the last 7 days`),
      statCell('Searches, total', String(st.totals?.s || 0), `since ${st.since}`)),
    h('div', { class: 'sec-head' }, h('h2', {}, 'Watch time'), h('div', { class: 'seg seg-inline' }, chips)),
    chartBox,
    h('div', { class: 'sec-head' }, h('h2', {}, 'Queue'), h('span', { class: 'n' }, 'what is waiting vs. what you finish')),
    queueHealth({ today: st.today, days }),
    ...ytSection(st.yt),
    ...kvSection(kv));
  drawChart();
}

// ---------- single playlist ----------
function renderPlaylist(playlistId) {
  stopPlayer();
  const p = S.playlists.find((x) => x.id === playlistId);
  if (!p) { location.hash = '#/playlists'; return; }
  document.title = p.title;

  const removePlaylist = async () => {
    if (!confirm('Remove this playlist and its videos?')) return;
    await api('/remove-playlist', { method: 'POST', body: JSON.stringify({ playlistId }) });
    S.playlists = S.playlists.filter((x) => x.id !== playlistId);
    location.hash = '#/playlists';
  };

  const n = (p.videos || []).length;
  $app.replaceChildren(
    h('a', { class: 'back', href: '#/playlists' }, ico('back'), 'Playlists'),
    h('div', { class: 'page-head' },
      h('div', {},
        h('h1', { class: 'page-title' }, p.title),
        h('div', { class: 'page-sub' }, `${n} video${n === 1 ? '' : 's'}${p.channel ? ' from ' + p.channel : ''}`))),
    h('div', { class: 'list' }, (p.videos || []).map((v) => item(v))),
    h('div', { class: 'row actions' },
      h('button', { class: 'danger', onclick: removePlaylist }, ico('trash'), 'Remove playlist')));
}

// ---------- usage stats: seconds actually played + videos finished ----------
// Counted on this device, parked in localStorage, and sent to /api/stats in batches (about every
// 5 minutes of playback, and when you leave the player), so KV writes stay tiny.
const PEND_KEY = 'orion_stats_pending';
const WATCH = { since: 0 };
function pend() {
  try { return { w: 0, f: 0, ...JSON.parse(localStorage.getItem(PEND_KEY) || '{}') }; } catch { return { w: 0, f: 0 }; }
}
function setPend(p) { try { localStorage.setItem(PEND_KEY, JSON.stringify(p)); } catch { /* ignore */ } }
function watchStart() { if (!WATCH.since) WATCH.since = Date.now(); }
// Move the running clock into the pending total. One chunk is capped at 90 s: if the tab was
// frozen in the background we would rather undercount than invent hours.
function watchBank(keepRunning) {
  if (!WATCH.since) return;
  const p = pend();
  p.w += Math.min(90, (Date.now() - WATCH.since) / 1000);
  setPend(p);
  WATCH.since = keepRunning ? Date.now() : 0;
}
function countFinished() { const p = pend(); p.f += 1; setPend(p); }
async function flushStats(force) {
  const p = pend();
  const w = Math.floor(p.w), f = p.f || 0;
  if (!w && !f) return;
  if (!force && w < 300 && !f) return;
  if (force && w < 10 && !f) return;            // a few seconds is not worth a write; it stays pending
  setPend({ w: p.w - w, f: 0 });
  const token = localStorage.getItem(TOKEN_KEY);
  try {
    const r = await fetch('/api/stats', {
      method: 'POST', keepalive: true,
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ w, f }),
    });
    if (!r.ok) throw new Error('stats ' + r.status);
  } catch {
    const q = pend(); q.w += w; q.f += f; setPend(q);   // try again with the next batch
  }
}

// ---------- player (Video.js + official YouTube embed) ----------
let player = null, tickTimer = null, lastSync = 0, curId = null;

function pushProgress() {
  const id = curId, p = S.progress[id];
  if (!id || !p) return;
  lastSync = Date.now();
  const token = localStorage.getItem(TOKEN_KEY);
  fetch('/api/progress', {
    method: 'POST',
    keepalive: true,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ id, t: p.t, d: p.d, done: !!p.done }),
  }).catch(() => {});
}

function record(sync) {
  if (!player || !curId) return;
  try {
    const t = player.currentTime(), d = player.duration();
    if (!Number.isFinite(t)) return;
    const prev = S.progress[curId] || {};
    S.progress[curId] = {
      t, d: d > 0 ? d : prev.d || 0,
      done: !!prev.done || (d > 0 && t / d > 0.92),
      at: Date.now(),
    };
    if (!prev.done && S.progress[curId].done) countFinished();
    saveBackup();
    if (sync || Date.now() - lastSync > 60000) pushProgress();
  } catch { /* player not ready */ }
}

function stopPlayer() {
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  watchBank(); flushStats(true);
  if (player) {
    record(true);
    try { player.dispose(); } catch { /* ignore */ }
  }
  player = null;
  curId = null;
}
window.addEventListener('pagehide', () => { record(true); watchBank(); flushStats(true); });

// Keyboard shortcuts on the watch page: Space = play/pause, ←/→ = back/forward 10s.
// Capture phase + stopPropagation so a focused Video.js button or seek bar doesn't also react.
const SEEK_STEP = 10;
document.addEventListener('keydown', (e) => {
  if (!player || !curId) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const el = e.target;
  if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;

  const isSpace = e.code === 'Space' || e.key === ' ';
  const isLeft = e.key === 'ArrowLeft', isRight = e.key === 'ArrowRight';
  if (!isSpace && !isLeft && !isRight) return;

  e.preventDefault();
  e.stopPropagation();
  const ae = document.activeElement;
  if (ae && ae.closest && ae.closest('.video-js') && ae.blur) ae.blur(); // stop Space "clicking" a focused button

  try {
    if (isSpace) {
      if (player.paused()) player.play(); else player.pause();
    } else {
      const d = player.duration();
      let t = (player.currentTime() || 0) + (isRight ? SEEK_STEP : -SEEK_STEP);
      if (Number.isFinite(d) && d > 0) t = Math.min(t, Math.max(0, d - 0.5));
      player.currentTime(Math.max(0, t));
    }
  } catch { /* player not ready */ }
}, true);

function findVideo(id) {
  const standalone = S.videos.find((x) => x.id === id);
  if (standalone) return standalone;
  for (const pl of S.playlists) {
    const v = (pl.videos || []).find((x) => x.id === id);
    if (v) return v;
  }
  return null;
}

function nextUp(id) {
  // Check standalone first
  const i = S.videos.findIndex((v) => v.id === id);
  if (i !== -1) {
    const order = [...S.videos.slice(i + 1), ...S.videos.slice(0, Math.max(0, i))];
    return order.find((v) => statusOf(v) !== 'done') || null;
  }
  // Check playlist
  for (const pl of S.playlists) {
    const pIdx = (pl.videos || []).findIndex((v) => v.id === id);
    if (pIdx !== -1) {
      const pOrder = [...pl.videos.slice(pIdx + 1)];
      return pOrder.find((v) => statusOf(v) !== 'done') || null;
    }
  }
  return null;
}

// ---------- don't pause while dragging the seek bar ----------
// Video.js pauses the video when you start dragging the progress bar and then calls play() on release.
// On iPhone the YouTube embed refuses that play() (it only starts from a tap inside YouTube's own
// player), so the video ended up paused. Keep it playing while scrubbing instead.
function patchSeekBarNoPause() {
  const SeekBar = videojs.getComponent('SeekBar');
  if (!SeekBar || SeekBar.prototype.__noPause) return;
  const orig = SeekBar.prototype.handleMouseDown;
  SeekBar.prototype.handleMouseDown = function (event) {
    const pl = this.player_;
    pl.pause = () => {};                       // swallow the pause() Video.js does on mouse/touch down
    try { orig.call(this, event); } finally { delete pl.pause; }
    this.videoWasPlaying = false;              // so release doesn't call play() either
  };
  SeekBar.prototype.__noPause = true;
}

// ---------- skip back / forward buttons ----------
function registerSkipButtons() {
  if (videojs.getComponent('SkipBackButton')) return;
  const Button = videojs.getComponent('Button');
  const make = (delta, cls, label) => class extends Button {
    constructor(pl, options) { super(pl, options); this.controlText(label); }
    buildCSSClass() { return `vjs-skip-btn ${cls} ` + super.buildCSSClass(); }
    handleClick() {
      const pl = this.player();
      const d = pl.duration();
      let t = (pl.currentTime() || 0) + delta;
      if (Number.isFinite(d) && d > 0) t = Math.min(t, Math.max(0, d - 0.5));
      pl.currentTime(Math.max(0, t));
    }
  };
  videojs.registerComponent('SkipBackButton', make(-10, 'vjs-skip-back', 'Back 10 seconds'));
  videojs.registerComponent('SkipFwdButton', make(10, 'vjs-skip-fwd', 'Forward 10 seconds'));
}

// ---------- seek preview ----------
// Hovering (or dragging) the progress bar shows the frame at that spot, cut from YouTube's storyboard
// sprite sheets (board comes from /api/subs). The sheets are public images, so they load directly.
function attachSeekPreview(pl, board) {
  if (!board || !board.urls || !board.urls.length) return;
  const pc = pl.controlBar && pl.controlBar.getChild('progressControl');
  const bar = pc && pc.getChild('seekBar');
  if (!pc || !bar) return;
  const K = Math.min(1.6, 190 / board.w);                       // display scale
  const W = Math.round(board.w * K), H = Math.round(board.h * K);
  const perSheet = board.cols * board.rows;
  const frame = h('div', { class: 'yt-prev-frame', style: `width:${W}px;height:${H}px;background-size:${board.cols * W}px ${board.rows * H}px` });
  const label = h('div', { class: 'yt-prev-time' });
  const tip = h('div', { class: 'yt-prev' }, frame, label);
  pc.el().appendChild(tip);
  let warmed = false;
  const warm = () => { if (warmed) return; warmed = true; board.urls.forEach((u) => { new Image().src = u; }); };

  const show = (clientX) => {
    const d = pl.duration();
    if (!(d > 0)) return;
    warm();
    const r = bar.el().getBoundingClientRect(), pr = pc.el().getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / (r.width || 1)));
    const t = f * d;
    const step = board.interval > 0 ? board.interval : d / board.count;
    const i = Math.min(board.count - 1, Math.floor(t / step));
    const sheet = Math.floor(i / perSheet), k = i % perSheet;
    frame.style.backgroundImage = `url("${board.urls[sheet]}")`;
    frame.style.backgroundPosition = `${-(k % board.cols) * W}px ${-Math.floor(k / board.cols) * H}px`;
    label.textContent = fmtDur(t) || '0:00';
    const half = W / 2 + 6;
    tip.style.left = Math.min(pr.width - half, Math.max(half, clientX - pr.left)) + 'px';
    tip.classList.add('on');
  };
  const hide = () => tip.classList.remove('on');
  const el = pc.el();
  el.addEventListener('mousemove', (e) => show(e.clientX));
  el.addEventListener('mouseleave', hide);
  el.addEventListener('touchstart', (e) => show(e.touches[0].clientX), { passive: true });
  el.addEventListener('touchmove', (e) => show(e.touches[0].clientX), { passive: true });
  el.addEventListener('touchend', hide);
  el.addEventListener('touchcancel', hide);
}

// ---------- subtitles ----------
// YouTube's own captions are drawn inside the iframe, and the iframe is cropped top and bottom to hide
// its branding, which cuts them off. So the page draws subtitles itself, over the player: the track list
// comes from /api/subs, the cues from /api/captions (json3), and a small overlay shows the current line.
const SUBS_PREF = 'yt_subs_lang';   // 'off' | 'en' | 'en:auto'

function parseJson3(d, auto) {
  const cues = [];
  for (const ev of (d && d.events) || []) {
    if (!ev.segs) continue;
    const text = ev.segs.map((g) => g.utf8 || '').join('').replace(/​/g, '').replace(/[ \t]*\n[ \t]*/g, '\n').trim();
    if (!text) continue;
    const s = (ev.tStartMs || 0) / 1000;
    const cue = { s, e: s + (ev.dDurationMs || 2000) / 1000, t: text };
    // auto-generated captions time every word (tOffsetMs); keep that for the active-word highlight
    if (auto) cue.w = ev.segs.map((g) => ({ x: (g.utf8 || '').replace(/​/g, ''), at: s + (g.tOffsetMs || 0) / 1000 }));
    cues.push(cue);
  }
  cues.sort((a, b) => a.s - b.s);
  // YouTube's end times are often too early (the last word vanishes, or the next line's first word is
  // missed). Keep every line up on screen for long enough to read, and a little past its end.
  for (const c of cues) {
    const words = c.t.split(/\s+/).length;
    c.e = Math.max(c.e + 0.6, c.s + Math.min(1 + words * 0.3, 6));
  }
  // then keep each line up until the next one replaces it, but never more than 3s past its own end
  for (let i = 0; i < cues.length - 1; i++) cues[i].e = Math.max(cues[i].e, Math.min(cues[i + 1].s, cues[i].e + 3));
  return cues.filter((c) => c.e - c.s > 0.05);
}

// look of the overlay: each option is [label, value]; the chosen indexes are remembered
const SUB_FMT_PREF = 'yt_subs_fmt';
const SUB_FMT = {
  size: ['Size', [['Small', .8], ['Medium', 1], ['Large', 1.35], ['Huge', 1.8]]],
  color: ['Color', [['White', '#fff'], ['Yellow', '#ffe14d'], ['Cyan', '#5eead4'], ['Green', '#86ef6c'], ['Custom', null]]],
  style: ['Style', [['Box', ['rgba(0,0,0,.72)', 'none']], ['Light box', ['rgba(0,0,0,.35)', 'none']],
    ['Shadow', ['transparent', '0 1px 3px #000, 0 0 7px #000, 0 0 2px #000']],
    ['Outline', ['transparent', '-1.5px 0 #000, 1.5px 0 #000, 0 -1.5px #000, 0 1.5px #000, -1px -1px #000, 1px 1px #000, -1px 1px #000, 1px -1px #000']]]],
};
const SUB_FMT_DEFAULT = { size: 1, color: 0, style: 0, custom: '#ff7ac6' };

function attachSubtitles(pl, id) {
  const box = h('div', { class: 'yt-subs' });
  pl.el().appendChild(box);
  const sub = { state: 'loading', tracks: [], active: null, loading: null, error: '', cues: [], seq: 0, onchange: null };
  pl.ytSubs = sub;
  const changed = () => { if (sub.onchange) sub.onchange(); };

  // size / color / style of the overlay
  sub.fmt = { ...SUB_FMT_DEFAULT };
  try { const f = JSON.parse(localStorage.getItem(SUB_FMT_PREF) || '{}'); if (/^#[0-9a-f]{6}$/i.test(f.custom)) sub.fmt.custom = f.custom; for (const k of ['size', 'color', 'style']) if (Number.isInteger(f[k]) && SUB_FMT[k][1][f[k]]) sub.fmt[k] = f[k]; } catch { /* ignore */ }
  const applyFmt = () => {
    const f = sub.fmt, st = SUB_FMT.style[1][f.style][1];
    box.style.setProperty('--sub-scale', SUB_FMT.size[1][f.size][1]);
    box.style.setProperty('--sub-color', SUB_FMT.color[1][f.color][1] || f.custom);
    box.style.setProperty('--sub-bg', st[0]);
    box.style.setProperty('--sub-shadow', st[1]);
  };
  sub.fmtLabel = (k) => SUB_FMT[k][1][sub.fmt[k]][0];
  sub.fmtCycle = (k) => {
    sub.fmt[k] = (sub.fmt[k] + 1) % SUB_FMT[k][1].length;
    applyFmt(); changed();
    try { localStorage.setItem(SUB_FMT_PREF, JSON.stringify(sub.fmt)); } catch { /* ignore */ }
  };
  // colour picker: `final` false = live preview while dragging, true = picked (save and refresh menus)
  sub.fmtCustom = (hex, final) => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    sub.fmt.custom = hex; sub.fmt.color = SUB_FMT.color[1].length - 1; applyFmt();
    if (!final) return;
    changed();
    try { localStorage.setItem(SUB_FMT_PREF, JSON.stringify(sub.fmt)); } catch { /* ignore */ }
  };
  sub.fmtReset = () => {
    sub.fmt = { ...SUB_FMT_DEFAULT }; applyFmt(); changed();
    try { localStorage.removeItem(SUB_FMT_PREF); } catch { /* ignore */ }
  };
  applyFmt();

  sub.choose = async (track) => {
    const my = ++sub.seq;
    sub.error = '';
    if (!track) {
      sub.active = null; sub.cues = []; sub.loading = null;
      try { localStorage.setItem(SUBS_PREF, 'off'); } catch { /* ignore */ }
      return changed();
    }
    sub.loading = track; changed();
    try {
      const u = new URL(track.base);
      u.searchParams.set('fmt', 'json3');
      const cues = parseJson3(await api('/captions?url=' + encodeURIComponent(u.toString())), track.auto);
      if (my !== sub.seq) return;
      if (!cues.length) throw new Error('empty');
      sub.cues = cues; sub.active = track;
      try { localStorage.setItem(SUBS_PREF, track.lang + (track.auto ? ':auto' : '')); } catch { /* ignore */ }
    } catch (e) {
      if (my !== sub.seq || e.message === 'unauthorized') return;
      sub.error = "Couldn't load those subtitles.";
    }
    sub.loading = null; changed();
  };

  // show the cue that covers the current time (polling also copes with seeking and pausing).
  // Auto-generated cues carry per-word times: the word being spoken gets class "on" (bright), the rest are dimmed.
  let last = null, words = [];
  const linesOf = (c) => {
    if (!c.w) return c.t.split('\n').map((x) => [{ x, at: null }]);
    const lines = [[]];
    for (const g of c.w) g.x.split('\n').forEach((part, i) => {
      if (i) lines.push([]);
      if (part) lines[lines.length - 1].push({ x: part, at: g.at });
    });
    return lines.filter((l) => l.some((g) => g.x.trim()));
  };
  const tick = () => {
    let live = [], t = 0;
    if (sub.active && sub.cues.length) {
      t = pl.currentTime() || 0;
      const c = sub.cues;
      let lo = 0, hi = c.length - 1, hit = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].s <= t + 0.15) { hit = m; lo = m + 1; } else hi = m - 1; }
      // lines can now overlap: show the latest one, plus the previous one if it is still up
      for (let i = hit; i >= 0 && i > hit - 4; i--) if (t < c[i].e && !live.some((x) => x.t === c[i].t)) live.unshift(c[i]);
      live = live.slice(-2);
    }
    const key = live.map((x) => x.t).join('\n');
    if (key !== last) {
      last = key; words = [];
      box.replaceChildren(...live.flatMap((c, ci) => linesOf(c).map((ln) => {
        const first = ln[0], end = ln[ln.length - 1];
        return h('span', { class: 'ln' }, ...ln.map((g, i) => {
          const txt = (g === first ? g.x.replace(/^\s+/, '') : g.x);
          const out = g === end ? txt.replace(/\s+$/, '') : txt;
          if (g.at == null || !out.trim()) return out;
          const el = h('span', { class: 'w' }, out);
          if (ci === live.length - 1) words.push({ el, at: g.at });
          return el;
        }));
      })));
      if (words.length) box.classList.add('hl'); else box.classList.remove('hl');
    }
    // current word = the last one whose time has come (only in the newest line group)
    let cur = -1;
    for (let i = 0; i < words.length; i++) if (words[i].at <= t + 0.05) cur = i; else break;
    words.forEach((w, i) => w.el.classList.toggle('on', i === cur));
  };
  const iv = setInterval(tick, 60);
  pl.on('dispose', () => clearInterval(iv));

  api('/subs?id=' + id).then((d) => {
    if (pl.isDisposed && pl.isDisposed()) return;
    try { if (pl.np) pl.np.setBoard(d && d.board); else attachSeekPreview(pl, d && d.board); } catch { /* preview is optional */ }
    sub.tracks = (d && d.tracks) || [];
    sub.state = sub.tracks.length ? 'ready' : 'none';
    changed();
    // switch on the language picked last time, if this video has it (manual track first)
    let pref = null; try { pref = localStorage.getItem(SUBS_PREF); } catch { /* ignore */ }
    if (sub.tracks.length && pref && pref !== 'off') {
      const [lang, auto] = pref.split(':');
      const pick = sub.tracks.find((t) => t.lang === lang && t.auto === !!auto) || sub.tracks.find((t) => t.lang === lang);
      if (pick) sub.choose(pick);
    }
  }).catch(() => { sub.state = 'none'; changed(); });
}

// ---------- settings (gear) menu: playback speed + subtitles ----------
// (No quality picker: YouTube's embed ignores quality requests; it chooses by iframe size.)

function registerSettingsButton() {
  if (videojs.getComponent('YtSettingsButton')) return;
  const Button = videojs.getComponent('Button');

  class YtSettingsButton extends Button {
    constructor(pl, options) {
      super(pl, options);
      this.controlText('Settings');
      this.view = 'root';      // 'root' | 'speed' | 'subs'
      this.panel = null;
      this.onDocClick = (ev) => {
        if (this.panel && !this.panel.contains(ev.target) && !this.el().contains(ev.target)) this.close();
      };
      this.onKey = (ev) => { if (ev.key === 'Escape') this.close(); };
      this.onInactive = () => this.close();
    }
    buildCSSClass() { return 'vjs-icon-cog vjs-settings-btn ' + super.buildCSSClass(); }
    handleClick() { if (this.panel) this.close(); else this.open(); }
    dispose() { this.close(); super.dispose(); }

    open() {
      this.view = 'root';
      this.panel = document.createElement('div');
      this.panel.className = 'yt-settings';
      this.render();
      this.player().el().appendChild(this.panel);
      this.el().setAttribute('aria-expanded', 'true');
      document.addEventListener('click', this.onDocClick, true);
      document.addEventListener('keydown', this.onKey);
      this.player().on('userinactive', this.onInactive);
      const sub = this.player().ytSubs;
      if (sub) sub.onchange = () => { if (this.panel) this.render(); };
    }
    close() {
      if (!this.panel) return;
      try { const sub = this.player().ytSubs; if (sub) sub.onchange = null; } catch { /* disposed */ }
      this.panel.remove();
      this.panel = null;
      try { this.el().setAttribute('aria-expanded', 'false'); } catch { /* disposed */ }
      document.removeEventListener('click', this.onDocClick, true);
      document.removeEventListener('keydown', this.onKey);
      try { this.player().off('userinactive', this.onInactive); } catch { /* disposed */ }
    }

    row(label, value, onClick, opts = {}) {
      const r = document.createElement('div');
      r.className = 'yt-set-row' + (opts.head ? ' head' : '') + (opts.on ? ' on' : '');
      r.setAttribute('role', 'button');
      r.tabIndex = 0;
      const l = document.createElement('span');
      l.className = 'yt-set-label';
      l.textContent = (opts.head ? '‹  ' : '') + label;
      r.appendChild(l);
      const v = document.createElement('span');
      v.className = 'yt-set-val';
      v.textContent = opts.on ? '✓' : (value ? value + (opts.chev ? '  ›' : '') : (opts.chev ? '›' : ''));
      r.appendChild(v);
      r.addEventListener('click', (ev) => { ev.stopPropagation(); onClick(); });
      r.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') onClick(); });
      return r;
    }
    render() {
      if (!this.panel) return;
      const pl = this.player();
      const rows = [];
      const toRoot = () => { this.view = 'root'; this.render(); };
      if (this.view === 'speed') {
        rows.push(this.row('Playback speed', '', toRoot, { head: true }));
        const cur = pl.playbackRate();
        (pl.playbackRates() || [0.5, 1, 1.5, 2]).forEach((r) => {
          rows.push(this.row(r === 1 ? 'Normal' : r + 'x', '', () => { pl.playbackRate(r); toRoot(); }, { on: r === cur }));
        });
      } else if (this.view === 'substyle') {
        const sub = pl.ytSubs;
        rows.push(this.row('Subtitle style', '', () => { this.view = 'subs'; this.render(); }, { head: true }));
        for (const k of ['size', 'color', 'style']) rows.push(this.row(SUB_FMT[k][0], sub.fmtLabel(k), () => sub.fmtCycle(k)));
        const pick = h('input', { type: 'color', class: 'yt-cpick', value: sub.fmt.custom, 'aria-label': 'Pick a colour' });
        pick.addEventListener('input', () => sub.fmtCustom(pick.value, false));
        pick.addEventListener('change', () => sub.fmtCustom(pick.value, true));
        pick.addEventListener('click', (ev) => ev.stopPropagation());
        const prow = this.row('Pick color', '', () => pick.click());
        prow.lastChild.replaceChildren(pick);
        rows.push(prow);
        rows.push(this.row('Reset', '', () => sub.fmtReset()));
      } else if (this.view === 'subs') {
        const sub = pl.ytSubs;
        rows.push(this.row('Subtitles', '', toRoot, { head: true }));
        rows.push(this.row('Off', '', () => { sub.choose(null); toRoot(); }, { on: !sub.active && !sub.loading }));
        sub.tracks.forEach((t) => {
          const busy = sub.loading === t;
          rows.push(this.row(t.label, busy ? '…' : '', () => { sub.choose(t); toRoot(); }, { on: sub.active === t }));
        });
        if (sub.error) rows.push(this.row(sub.error, '', () => {}));
        rows.push(this.row('Appearance', '', () => { this.view = 'substyle'; this.render(); }, { chev: true }));
      } else {
        const rate = pl.playbackRate();
        rows.push(this.row('Playback speed', rate === 1 ? 'Normal' : rate + 'x', () => { this.view = 'speed'; this.render(); }, { chev: true }));
        const sub = pl.ytSubs;
        if (sub) {
          const val = sub.loading ? '…' : sub.active ? sub.active.label.replace(/\s*\(auto-generated\)/i, ' (auto)') : sub.state === 'none' ? 'Unavailable' : sub.state === 'loading' ? '…' : 'Off';
          rows.push(this.row('Subtitles', val, () => { if (sub.state === 'ready') { this.view = 'subs'; this.render(); } }, { chev: sub.state === 'ready' }));
        }
      }
      this.panel.classList.toggle('tall', this.view !== 'root'); // sub-lists get more height
      this.panel.replaceChildren(...rows);
      this.panel.scrollTop = 0;
    }
  }
  videojs.registerComponent('YtSettingsButton', YtSettingsButton);
}

// ---------- playlist sidebar on the watch page ----------
function playlistOf(id) {
  return S.playlists.find((pl) => (pl.videos || []).some((x) => x.id === id)) || null;
}

function playlistSidebar(pl, activeId) {
  const vids = pl.videos || [];
  const idx = vids.findIndex((x) => x.id === activeId);
  const items = vids.map((x, i) => {
    const prog = S.progress[x.id];
    const done = !!prog?.done;
    const total = x.duration || prog?.d || 0;
    const pct = prog && total ? Math.min(100, (prog.t / total) * 100) : 0;
    const active = x.id === activeId;
    return h('a', { class: 'pl-item' + (active ? ' active' : '') + (done ? ' done' : ''),
        href: '#/watch/' + x.id, 'aria-current': active ? 'true' : false },
      h('span', { class: 'pl-num' }, active ? ico('play') : String(i + 1)),
      h('div', { class: 'thumb' },
        h('img', { src: x.thumbnail || `https://i.ytimg.com/vi/${x.id}/hqdefault.jpg`, loading: 'lazy', alt: '' }),
        total ? h('span', { class: 'dur' }, fmtDur(total)) : null,
        pct > 0 && !done ? h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })) : null),
      h('div', { class: 'pl-info' },
        h('div', { class: 'pl-title' }, x.title),
        h('div', { class: 'dim small' }, done ? 'Watched' : (x.channel || ''))));
  });
  const list = h('div', { class: 'pl-list' }, items);
  const side = h('aside', { class: 'pl-side' },
    h('div', { class: 'pl-head' },
      h('div', { class: 'pl-name' }, pl.title),
      h('div', { class: 'dim small' }, `${pl.channel ? pl.channel + ', ' : ''}${idx + 1} of ${vids.length}`)),
    list);
  // centre the playing video in the list once it is in the DOM
  requestAnimationFrame(() => {
    const cur = list.querySelector('.pl-item.active');
    if (cur) list.scrollTop = Math.max(0, cur.offsetTop - (list.clientHeight - cur.offsetHeight) / 2);
  });
  return side;
}

function renderWatch(id) {
  const v = findVideo(id);
  if (!v) { location.hash = '#/'; return; }
  stopPlayer();
  if (window.Music) Music.pause();             // one thing at a time: the video takes over from the music
  curId = id;
  document.title = v.title;

  // Video.js needs a real <video> element present in the DOM before init.
  const videoEl = h('video', {
    id: 'vjs-player',
    class: 'video-js vjs-big-play-centered',
    playsinline: true,
  });
  const iframeWrap = h('div', { class: 'playerwrap' }, videoEl);

  const showOverlay = (title, text, buttons) => {
    iframeWrap.querySelector('.overlay')?.remove();
    iframeWrap.append(h('div', { class: 'overlay' },
      h('h2', {}, title),
      text ? h('p', {}, text) : null,
      h('div', { class: 'row' }, buttons)));
  };

  const removeVideo = async () => {
    if (!confirm('Remove this video from your library?')) return;
    stopPlayer();
    await api('/remove', { method: 'POST', body: JSON.stringify({ id }) });
    S.videos = S.videos.filter((x) => x.id !== id);
    delete S.progress[id]; saveBackup();
    location.hash = '#/';
  };

  const toggleDone = () => {
    const p = S.progress[id] || { t: 0, d: v.duration || 0 };
    S.progress[id] = { ...p, done: !p.done, at: Date.now() };
    if (S.progress[id].done) countFinished();
    saveBackup(); lastSync = 0; pushProgress();
    doneBtn.replaceChildren(...doneLabel());
  };
  const doneLabel = () => (S.progress[id]?.done ? [ico('circle'), 'Mark unwatched'] : [ico('check-circle'), 'Mark watched']);
  const doneBtn = h('button', { onclick: toggleDone }, ...doneLabel());

  const tagsEl = h('div', { class: 'tags' });
  const drawTags = () => tagsEl.replaceChildren(...(v.tags || []).map((t) => h('span', { class: 'tag' }, '#' + t)));
  const editTags = async () => {
    const val = prompt('Tags (comma separated, max 5)', (v.tags || []).join(', '));
    if (val === null) return;
    const r = await api('/tags', { method: 'POST', body: JSON.stringify({ id, tags: val.split(',') }) });
    v.tags = r.video.tags; drawTags();
  };
  drawTags();

  // Show a loading spinner inside the player while stream URLs are fetched
  const loadingEl = h('div', { class: 'player-loading' },
    h('div', { class: 'spinner' }),
    h('p', {}, 'Loading stream…'));
  iframeWrap.append(loadingEl);

  const pl = playlistOf(id);
  $app.replaceChildren(
    h('button', { class: 'back', onclick: () => {
      let from = ''; try { from = sessionStorage.getItem(FROM_KEY) || ''; } catch { /* ignore */ }
      // straight to where you came from; opened by link: the video's playlist, else the queue
      location.hash = from || (pl ? '#/playlist/' + pl.id : '#/');
    } }, ico('back'), 'Back'),
    h('div', { class: 'watch-layout' + (pl ? ' has-pl' : '') },
      h('div', { class: 'watch-main' },
        iframeWrap,
        h('div', { class: 'watchmeta' },
          h('h2', {}, v.title),
          h('div', { class: 'dim' }, v.channel ? h('a', { href: chanHref(v) }, v.channel) : null),
          tagsEl,
          h('div', { class: 'row actions' }, doneBtn,
            h('button', { onclick: editTags }, ico('tag'), 'Edit tags'),
            h('button', { class: 'danger', onclick: removeVideo }, ico('trash'), 'Remove')))),
      pl ? playlistSidebar(pl, id) : null));

  // Play through YouTube's official embedded player, driven by Video.js via the
  // videojs-youtube tech. Video.js keeps the same API (currentTime, duration,
  // play/pause/ended events), so the resume + progress code above is unchanged.
  // Nothing here scrapes YouTube or proxies streams, so it works from any network.
  loadingEl.remove();

  const prog = S.progress[id];
  const startTime = prog && !prog.done && prog.t > 10 ? Math.max(0, Math.floor(prog.t) - 3) : 0;

  const failOverlay = (text) => showOverlay("Can't play this video", text,
    [h('button', { class: 'danger', onclick: removeVideo }, 'Remove from library'),
     h('button', { onclick: () => { location.hash = '#/'; } }, 'Back to library')]);

  if (typeof videojs === 'undefined' || !videojs.getTech || !videojs.getTech('Youtube')) {
    failOverlay('The player library failed to load. Check your connection and reload.');
    return;
  }

  registerSkipButtons();
  registerSettingsButton();
  patchSeekBarNoPause();

  // Which control skin: the new glass one (player.js) or the old Video.js one.
  // Switch back with  localStorage.setItem('yt_player', 'classic')  in the browser console.
  const GLASS = typeof GlassPlayer !== 'undefined' && localStorage.getItem('yt_player') !== 'classic';

  player = videojs('vjs-player', {
    techOrder: ['youtube'],
    sources: [{ type: 'video/youtube', src: 'https://www.youtube.com/watch?v=' + id }],
    controls: !GLASS,                // GLASS: the page draws its own controls (player.js)
    bigPlayButton: false,
    autoplay: true,
    fluid: false,
    fill: true,
    playbackRates: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
    // ytControls: 0 hides YouTube's own player UI so only the Video.js controls show.
    youtube: { ytControls: 0, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0 },
    controlBar: GLASS ? false : {
      children: [
        'currentTimeDisplay', 'timeDivider', 'durationDisplay',
        'SkipBackButton', 'playToggle', 'SkipFwdButton', 'volumePanel',
        'progressControl',
        { name: 'spacer', className: 'vjs-spacer' },
        'YtSettingsButton', 'fullscreenToggle',
      ],
    },
  });

  attachSubtitles(player, id);
  if (GLASS) player.np = GlassPlayer.attach(player, { duration: v.duration });

  // Opaque cover (video thumbnail) shown until the first frame plays, so YouTube's
  // title bar is never visible while loading.
  const cover = h('div', { class: 'yt-cover',
    style: `background-image:url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)` });
  player.el().appendChild(cover);

  // false = a paused video keeps showing its current frame (readable). Set to true to
  // hide YouTube's paused-state "more videos" panel behind the thumbnail instead.
  const COVER_ON_PAUSE = false;
  let pauseTimer = null;
  const showCover = () => cover.classList.add('on');
  const hideCover = () => { clearTimeout(pauseTimer); cover.classList.remove('on'); };
  showCover();
  // Autoplay blocked (e.g. iPhone): drop the cover so YouTube's own centre play button is visible
  setTimeout(() => { if (curId === id && player && player.paused()) hideCover(); }, 4000);

  // Keep the whole picture visible: the iframe is oversized (to push YouTube's title/logo out of
  // view), so narrow it to the video's aspect ratio. Any leftover space is black side bars.
  const HQ_ON = localStorage.getItem('yt_hq') !== 'off';
  const HQ_WIDTH = 1920;                 // 1080p ceiling: steadier playback and a quicker recovery after a seek than 4K
  let aspect = 16 / 9;
  const fitFrame = () => {
    const el = player && player.el();
    if (!el) return;
    // a docked control bar (player.css --bar) takes the bottom band; the picture gets the rest
    const bar = parseFloat(getComputedStyle(el).getPropertyValue('--bar')) || 0;
    const W = el.clientWidth, H = el.clientHeight - bar;
    if (!W || H <= 0) return;
    const fw = Math.round(Math.min(W, aspect * H));
    el.style.setProperty('--fw', fw + 'px');
    // Highest quality: YouTube's embed picks its resolution from the iframe's size, and a quality request
    // is ignored. So lay the iframe out at HQ_WIDTH wide (1080p worth of pixels) and shrink it back
    // to the real size with a CSS scale (see .hq in style.css). Turn off: localStorage.setItem('yt_hq','off')
    const S = fw / HQ_WIDTH;
    if (HQ_ON && S > 0 && S < 1) { el.style.setProperty('--S', S); el.classList.add('hq'); }
    else el.classList.remove('hq');
  };
  let sizeWatcher = null;
  if (typeof ResizeObserver !== 'undefined') { sizeWatcher = new ResizeObserver(fitFrame); sizeWatcher.observe(player.el()); }
  else window.addEventListener('resize', fitFrame);
  // iOS reports stale sizes right after a rotation, so re-fit once things settle too
  const refitSoon = () => {
    fitFrame(); setTimeout(fitFrame, 350);
    // Home Screen apps on iOS can leave the page scrolled/zoomed sideways after a rotation
    if (document.body.classList.contains('vjs-full-window')) setTimeout(() => { try { window.scrollTo(0, 0); } catch { /* ignore */ } }, 350);
  };
  window.addEventListener('orientationchange', refitSoon);
  window.addEventListener('resize', refitSoon);
  player.on('fullscreenchange', refitSoon);
  player.on('dispose', () => {
    if (sizeWatcher) sizeWatcher.disconnect();
    window.removeEventListener('resize', fitFrame);
    window.removeEventListener('resize', refitSoon);
    window.removeEventListener('orientationchange', refitSoon);
  });
  fitFrame();
  api('/aspect?id=' + id).then((d) => {
    if (curId === id && d && d.ratio > 0.4 && d.ratio < 3) { aspect = d.ratio; fitFrame(); }
  }).catch(() => { /* keep 16:9 */ });

  // Watchdog: if YouTube's player never initialises (blocked script/iframe, e.g. by a browser's
  // content blocker), every control is inert. Say so instead of failing silently.
  setTimeout(() => {
    if (curId !== id || !player) return;
    let ok = false;
    try {
      const t = player.tech({ IWillNotUseThisInPlugins: true });
      ok = !!(t && t.ytPlayer && t.ytPlayer.getPlayerState);
    } catch { /* tech not available */ }
    if (!ok) {
      showOverlay("YouTube player didn't load",
        'Your browser may be blocking youtube.com (e.g. a built-in content blocker). Allow youtube.com for this site, then reload.',
        [h('button', { class: 'primary', onclick: () => location.reload() }, 'Reload'),
         h('button', { onclick: () => { location.hash = '#/'; } }, 'Back to library')]);
    }
  }, 8000);

  player.ready(() => {
    // After a seek, YouTube's getCurrentTime() keeps returning the OLD time for a moment, so the bar and
    // clock flicked back to where you were, then forward to the target. Report the seek target until
    // YouTube catches up (or ~2.5 s pass).
    try {
      const tech = player.tech({ IWillNotUseThisInPlugins: true });
      const rawSet = tech.setCurrentTime.bind(tech), rawGet = tech.currentTime.bind(tech);
      let target = null, until = 0;
      tech.setCurrentTime = (sec) => { target = Number(sec); until = Date.now() + 2500; rawSet(sec); };
      tech.currentTime = () => {
        const c = rawGet();
        if (target === null) return c;
        if (Math.abs(c - target) < 1.5 || Date.now() > until) { target = null; return c; }
        return target;
      };
    } catch { /* tech not available */ }

    if (startTime > 0) {
      player.one('loadedmetadata', () => {
        if (player.currentTime() < 1) player.currentTime(startTime);
      });
    }

    player.one('playing', () => {   // our own subtitles replace YouTube's (which the crop would hide)
      try { player.tech({ IWillNotUseThisInPlugins: true }).ytPlayer.unloadModule('captions'); } catch { /* not available */ }
    });

    player.on('playing', () => {
      hideCover();
    });

    player.on('play', () => {
      iframeWrap.querySelector('.overlay')?.remove();
      hideCover();
      if (!tickTimer) tickTimer = setInterval(() => { record(false); watchBank(true); flushStats(false); }, 5000);
    });

    player.on('playing', watchStart);
    player.on('waiting', () => watchBank());
    player.on('pause', () => {
      watchBank();
      record(true);
      clearTimeout(pauseTimer);
      if (COVER_ON_PAUSE) pauseTimer = setTimeout(() => { if (player && player.paused()) showCover(); }, 250);
    });

    player.on('ended', () => {
      const p2 = S.progress[id] || {};
      watchBank();
      if (!p2.done) countFinished();
      S.progress[id] = { ...p2, t: p2.d || p2.t || 0, done: true, at: Date.now() };
      saveBackup(); pushProgress();
      const nxt = nextUp(id);
      showOverlay('Done.',
        nxt ? `Up next in your list: ${nxt.title}` : "That's everything in your list.",
        [nxt ? h('button', { class: 'primary', onclick: () => { location.hash = '#/watch/' + nxt.id; } }, 'Play next') : null,
         h('button', { onclick: () => { location.hash = '#/'; } }, 'Back to library')]);
    });

    player.on('error', () => {
      // YouTube error codes 101/150 = uploader disabled embedding.
      failOverlay('YouTube would not play this video here. The uploader may have disabled embedding, or it is private or removed.');
    });
  });
}

// ---------- YouTube search and channel pages ----------
const compactNum = new Intl.NumberFormat('en', { notation: 'compact' });

// Shorts are removed server-side (see functions/lib/shorts.js), so results are shown as returned.

// A result row with an Add button. Used by search and by channel pages.
function searchRow(v, say) {
  const isPlaylist = v.kind === 'playlist';
  const thumbSrc = v.thumbnail || (!isPlaylist ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : '');
  const bits = isPlaylist
    ? [v.count != null ? `${v.count} videos` : ''].filter(Boolean)
    : [v.duration ? fmtDur(v.duration) : '', v.views ? compactNum.format(v.views) + ' views' : '', v.year,
       v.embeddable === false ? 'not embeddable' : ''].filter(Boolean);

  const btn = h('button', { type: 'button' }, '');
  const thumb = h('div', { class: 'thumb' },
    thumbSrc ? h('img', { src: thumbSrc, alt: '', loading: 'lazy' }) : null);
  const typeClass = isPlaylist ? ' is-playlist' : (v.live ? ' is-live' : '');
  const typeLabel = isPlaylist
    ? h('div', { class: 'result-type-label playlist-label' }, ico('list'), 'PLAYLIST')
    : v.live ? h('div', { class: 'result-type-label live-label' }, h('i', {}), 'LIVE NOW') : null;
  const li = h('div', { class: 'item static' + typeClass },
    thumb,
    h('div', { class: 'item-body' },
      typeLabel,
      h('h3', {}, v.title),
      h('div', { class: 'item-meta' },
        !isPlaylist ? chanLink(v) : (v.channel ? h('span', {}, v.channel) : null),
        bits.map((b) => h('span', {}, b)))),
    btn);

  const setIn = () => { li.classList.add('is-added'); btn.className = ''; btn.disabled = true; btn.replaceChildren(ico('check'), 'In library'); };
  if (isPlaylist ? (v.in_library || S.playlists.some((p) => p.id === v.id)) : (v.in_library || findVideo(v.id))) { setIn(); return li; }

  btn.textContent = isPlaylist ? 'Add all' : 'Add';
  btn.className = 'primary';
  btn.addEventListener('click', async () => {
    btn.disabled = true; btn.textContent = 'Adding…';
    try {
      if (isPlaylist) {
        const r = await api('/add-playlist', { method: 'POST', body: JSON.stringify({ playlistId: v.id, tags: [] }) });
        li.classList.add('is-added'); btn.className = ''; btn.replaceChildren(ico('check'), `${r.added} added`);
        say(`Added ${r.added} of ${r.total} videos (${r.skipped} skipped).`, 'ok');
      } else {
        await api('/add', { method: 'POST', body: JSON.stringify({ id: v.id, title: v.title, channel: v.channel, duration: v.duration, tags: [] }) });
        v.in_library = true;
        li.classList.add('is-added'); btn.className = ''; btn.replaceChildren(ico('check'), 'Added');
        say('');
      }
      loadAll().catch(() => {});            // keep the library in sync
    } catch (e) {
      if (e.message === 'unauthorized') return;
      btn.className = 'primary';
      btn.textContent = isPlaylist ? 'Add all' : 'Add';
      btn.disabled = !!e.data?.duplicate || (e.data?.caps && e.data.caps.adds_left <= 0);
      if (e.data?.duplicate) { v.in_library = true; setIn(); }
      say(e.message, 'err');
    }
  });
  return li;
}

// The Search page: the input stays at the top, results (or the loader) live under it.
function searchPage() {
  let page = $app.querySelector(':scope > .search-page');
  if (page) return page;
  const input = h('input', { id: 'topq', type: 'search', placeholder: 'Search Orion', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'Search Orion' });
  const clear = h('button', { type: 'button', class: 'sp-clear', 'aria-label': 'Clear search' },
    svgIcon('M6 6l12 12M18 6L6 18'));
  const form = h('form', { class: 'sp-form', role: 'search' },
    svgIcon('', 'sp-lens', '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'), input, clear);
  const box = h('div', { class: 'sp-results' });
  page = h('div', { class: 'search-page' }, form, box);
  const sync = () => form.classList.toggle('has-text', input.value.length > 0);
  input.addEventListener('input', sync);
  clear.addEventListener('click', () => { input.value = ''; sync(); input.focus(); });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    input.blur();
    S.lastSearch = null;                              // pressing Enter always searches fresh
    const target = '#/search/' + encodeURIComponent(q);
    if (location.hash === target) route(); else location.hash = target;
  });
  page._input = input; page._box = box; page._sync = sync;
  $app.replaceChildren(page);
  return page;
}
function svgIcon(d, cls = '', inner = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  s.innerHTML = inner || `<path d="${d}"/>`;
  return s;
}

async function renderSearch(q) {
  stopPlayer();
  document.title = q ? `${q} · Orion` : 'Search · Orion';
  const page = searchPage();
  const box = page._box;
  if (document.activeElement !== page._input) page._input.value = q;
  page._sync();
  if (!q) { box.replaceChildren(); page._input.focus(); return; }

  const cached = S.lastSearch && S.lastSearch.q === q ? S.lastSearch.results : null;
  // Vertical (Shorts-style) videos are hidden by default. A quiet link under the results reveals them
  // below a divider. The choice is remembered in this browser.
  const readShow = () => { try { return localStorage.getItem('showShorts') === '1'; } catch { return false; } };
  const saveShow = (on) => { try { localStorage.setItem('showShorts', on ? '1' : '0'); } catch {} };
  let showShorts = readShow();

  const renderResults = (all, error = '') => {
    const normal = all.filter((x) => !x.vertical).slice(0, 50);
    const vertical = all.filter((x) => x.vertical);
    const msg = h('p', { class: 'msg' }, error || ((normal.length || (showShorts && vertical.length)) ? '' : 'Nothing found. Try different words.'));
    const say = (t, kind) => { msg.textContent = t || ''; msg.className = 'msg' + (kind ? ' ' + kind : ''); };
    const list = h('div', { class: 'list' });
    list.replaceChildren(...normal.map((item) => searchRow(item, say)));

    const parts = [];
    if (!error) parts.push(h('div', { class: 'sec-head' }, h('h2', {}, `Results for \u201c${q}\u201d`), h('span', { class: 'n' }, `${normal.length} titles`)));
    parts.push(msg, list);
    if (!error && vertical.length) {
      if (showShorts) {
        const more = h('div', { class: 'list' });
        more.replaceChildren(...vertical.map((item) => searchRow(item, say)));
        parts.push(h('hr', { class: 'shorts-divider' }), more);
      }
      parts.push(h('button', {
        type: 'button', class: 'shorts-toggle',
        onclick: () => { showShorts = !showShorts; saveShow(showShorts); renderResults(all, error); },
      }, showShorts ? 'Hide vertical videos' : `${vertical.length} vertical video${vertical.length === 1 ? '' : 's'} hidden · show`));
    }
    box.replaceChildren(h('div', { class: 'search-results-enter search-results-view' }, ...parts));
  };

  if (cached) {
    renderResults(cached);
    return;
  }

  const logo = markEl();
  logo.classList.add('orion-loader-mark');
  const loader = h('div', { class: 'search-loading', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'search-loading-inner' },
      logo,
      h('div', { class: 'search-loading-wordmark' }, 'Orion'),
      h('p', { class: 'search-loading-caption' }, 'Finding your next watch…')));
  box.replaceChildren(loader);

  try {
    const r = await api('/search?q=' + encodeURIComponent(q));
    if (!loader.isConnected) return; // navigated away meanwhile
    S.lastSearch = { q, results: r.results };
    renderResults(r.results || []);
  } catch (e) {
    if (e.message === 'unauthorized' || !loader.isConnected) return;
    renderResults([], e.message);
  }
}

// A channel's latest uploads. It has an end on purpose: no endless scroll, no recommendations.
async function renderChannel(ref) {
  stopPlayer();
  document.title = 'Channel · Orion';
  const msg = h('p', { class: 'msg' });
  const list = h('div', { class: 'list chan-list' });   // chan-list: greyscale thumbnails, except what is already in the library
  const title = h('h1', { class: 'page-title' }, '');
  const sub = h('div', { class: 'page-sub' }, '');
  const say = (t, kind) => { msg.textContent = t || ''; msg.className = 'msg' + (kind ? ' ' + kind : ''); };

  // Videos | Playlists switch
  let info = null, view = 'videos';
  const vidBtn = h('button', { type: 'button', class: 'chip', 'aria-pressed': 'true', onclick: () => pick('videos') }, 'Videos');
  const plBtn = h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', onclick: () => pick('playlists') }, 'Playlists');
  const seg = h('div', { class: 'seg' }, vidBtn, plBtn);
  const more = h('button', { type: 'button', class: 'more', onclick: () => loadPlaylists() }, 'Show more playlists');
  more.hidden = true;
  const plState = (S.chanPl = S.chanPl || {})[ref] || (S.chanPl[ref] = { items: [], next: '', loaded: false, busy: false });

  function drawPlaylists() {
    list.replaceChildren(...plState.items.map((x) => searchRow(x, say)));
    say(plState.items.length ? '' : 'This channel has no public playlists.');
    more.hidden = !plState.next;
  }
  async function loadPlaylists() {
    if (plState.busy) return;
    plState.busy = true; more.disabled = true; say('Loading\u2026');
    try {
      const r = await api('/channel-playlists?' + new URLSearchParams({ id: info.channel.id, page: plState.next }));
      plState.items.push(...r.playlists); plState.next = r.next || ''; plState.loaded = true;
      if (list.isConnected && view === 'playlists') drawPlaylists();
    } catch (e) {
      if (list.isConnected && view === 'playlists') say(e.message, 'err');
    } finally { plState.busy = false; more.disabled = false; }
  }
  function pick(next) {
    if (!info) return;
    view = next;
    vidBtn.setAttribute('aria-pressed', String(view === 'videos'));
    plBtn.setAttribute('aria-pressed', String(view === 'playlists'));
    if (view === 'videos') return show(info);
    sub.textContent = 'Playlists';
    list.replaceChildren(); more.hidden = true; say('');
    if (plState.loaded) drawPlaylists(); else loadPlaylists();
  }
  $app.replaceChildren(
    h('button', { class: 'back', type: 'button', onclick: () => { if (history.length > 1) history.back(); else location.hash = '#/'; } }, ico('back'), 'Back'),
    h('div', { class: 'page-head' }, h('div', {}, title, sub)),
    seg, msg, list, more);

  const cached = S.chanCache && S.chanCache[ref];
  const show = (r) => {
    info = r; more.hidden = true;
    title.textContent = r.channel.title;
    document.title = r.channel.title + ' · Orion';
    sub.textContent = r.videos.length ? `Latest ${r.videos.length} uploads` : '';
    say(r.videos.length ? '' : 'No recent uploads that can be played here.');
    list.replaceChildren(...r.videos.map((x) => searchRow(x, say)), r.videos.length ? endMark('That is the end of the list.') : null);
  };
  if (cached) { show(cached); return; }

  say('Loading…');
  try {
    const qs = ref.startsWith('v~') ? 'video=' + encodeURIComponent(ref.slice(2)) : 'id=' + encodeURIComponent(ref);
    const r = await api('/channel?' + qs);
    if (!list.isConnected) return;
    (S.chanCache = S.chanCache || {})[ref] = r;
    show(r);
  } catch (e) {
    if (e.message === 'unauthorized' || !list.isConnected) return;
    say(e.message, 'err');
  }
}

// ---------- router ----------
function markTab() {
  const hash = location.hash;
  const tab = /^#\/(playlists|playlist\/)/.test(hash) ? 'playlists'
    : /^#\/stats/.test(hash) ? 'stats'
    : /^#\/search/.test(hash) ? 'search'
    : /^#\/music/.test(hash) ? 'music'
    : /^#\/watch\//.test(hash) ? '' : 'queue';
  document.querySelectorAll('#tabs a').forEach((a) => {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

function route() {
  // while watching, the side rail goes away so nothing else is a click away
  document.documentElement.classList.toggle('theatre', /^#\/watch\//.test(location.hash) && !!localStorage.getItem(TOKEN_KEY));
  // Remember the last page that is not a video, so Back on the watch page returns there however many
  // videos (e.g. through the playlist sidebar) were opened in between.
  if (!/^#\/watch\//.test(location.hash)) { try { sessionStorage.setItem(FROM_KEY, location.hash || '#/'); } catch { /* ignore */ } }
  paintThemeColor();
  markTab();
  document.documentElement.classList.remove('locked');
  window.scrollTo(0, 0);
  if (!localStorage.getItem(TOKEN_KEY)) return showLogin();
  const watchMatch = location.hash.match(/^#\/watch\/([A-Za-z0-9_-]{11})$/);
  if (watchMatch) return renderWatch(watchMatch[1]);
  const playlistMatch = location.hash.match(/^#\/playlist\/([A-Za-z0-9_-]+)$/);
  if (playlistMatch) return renderPlaylist(playlistMatch[1]);
  if (location.hash === '#/playlists') return renderPlaylists();
  if (location.hash === '#/stats') return renderStats();
  const chanMatch = location.hash.match(/^#\/channel\/(v~[A-Za-z0-9_-]{11}|UC[A-Za-z0-9_-]{22})$/);
  if (chanMatch) return renderChannel(chanMatch[1]);
  if (/^#\/setup/.test(location.hash) && window.Setup) return Setup.render($app);
  if (location.hash === '#/search') return renderSearch('');
  if (/^#\/music(\/search)?\/?$/.test(location.hash)) return Music.render(location.hash.includes('search') ? 'search' : 'library');
  const musicMatch = location.hash.match(/^#\/music\/search\/(.+)$/);
  if (musicMatch) { let q = ''; try { q = decodeURIComponent(musicMatch[1]); } catch { q = musicMatch[1]; } return Music.render('search', q); }
  const searchMatch = location.hash.match(/^#\/search\/(.+)$/);
  if (searchMatch) { let q = ''; try { q = decodeURIComponent(searchMatch[1]); } catch { q = searchMatch[1]; } return renderSearch(q); }
  renderLibrary();
}

async function boot() {
  if (!localStorage.getItem(TOKEN_KEY)) return showLogin();
  try {
    await loadAll();
    route();
    flushStats(true);                              // send anything a closed tab left pending
  } catch (e) {
    if (e.message !== 'unauthorized') {
      $app.replaceChildren(h('p', { class: 'msg err' }, 'Could not load library: ' + e.message),
        h('button', { onclick: boot }, 'Retry'));
    }
  }
}

// desktop dock: opens when an icon is hovered (or keyboard-focused) and stays open until the pointer leaves the dock area
(() => {
  const rail = document.querySelector('.rail');
  let hover = false, focus = false;
  const sync = () => rail.classList.toggle('open', hover || focus);
  // only the icons open it (not the logo or the empty strip); once open, the whole dock area keeps it open
  for (const el of [rail.querySelector('.tabs'), rail.querySelector('.lock')]) {
    el.addEventListener('pointerenter', () => { hover = true; sync(); });
  }
  rail.addEventListener('pointerleave', () => { hover = false; sync(); });
  // keyboard focus on an icon opens it; a mouse click (which also focuses) and the logo do not
  rail.addEventListener('focusin', (e) => { if (!e.target.closest('.tabs, .lock') || !e.target.matches(':focus-visible')) return; focus = true; sync(); });
  rail.addEventListener('focusout', (e) => { if (!rail.contains(e.relatedTarget)) { focus = false; sync(); } });
})();

document.getElementById('lock')?.addEventListener('click', () => { localStorage.removeItem(TOKEN_KEY); showLogin(); });

window.addEventListener('hashchange', route);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement) && location.hash !== '#/' && location.hash !== '' && !/^#\/setup/.test(location.hash)) location.hash = '#/';
});
boot();
