'use strict';

const $ = (s) => document.querySelector(s);
// Your own Orion server (the address your Deploy to Cloudflare gave you). The API answers with open CORS
// headers, so the extension needs no host permissions for it.
const cfg = { base: '', token: '' };

const nf = new Intl.NumberFormat('en', { notation: 'compact' });

function fmtDur(s) {
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}

function say(text, kind) {
  const el = $('#msg');
  el.textContent = text || '';
  el.className = 'msg' + (kind ? ' ' + kind : '');
}

function showCaps(c) {
  // Caps set to 99999 — no need to show counts. Only block if truly exhausted.
  const locked = c && c.searches_left <= 0;
  $('#q').disabled = locked;
  $('#searchForm button').disabled = locked;
  if (locked) say('Search locked. Try again tomorrow.', 'err');
}

async function loadCfg() {
  const s = await chrome.storage.local.get(['base', 'token']);
  cfg.base = (s.base || '').replace(/\/+$/, '');
  cfg.token = s.token || '';
  $('#base').value = cfg.base;
  $('#token').value = cfg.token;
}

async function api(path, opts = {}) {
  const res = await fetch(cfg.base + '/api' + path, {
    ...opts,
    headers: { authorization: 'Bearer ' + cfg.token, ...(opts.body ? { 'content-type': 'application/json' } : {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(res.status === 401 ? 'Wrong or missing password. Open settings (⚙).' : data.error || 'HTTP ' + res.status);
    e.data = data;
    throw e;
  }
  return data;
}

function broadcastAdd(video) {
  try {
    new BroadcastChannel('yt-curator').postMessage({ type: 'added', video });
  } catch { /* ignore */ }
}

function row(v) {
  const isPlaylist = v.kind === 'playlist';

  // Thumbnail
  const thumb = v.thumbnail
    ? Object.assign(document.createElement('img'), {
        src: v.thumbnail, alt: '', className: 'thumb-sm', loading: 'lazy',
      })
    : null;

  // Info block
  const t = document.createElement('div'); t.className = 't'; t.textContent = v.title;
  const m = document.createElement('div'); m.className = 'm';
  if (isPlaylist) {
    m.textContent = `📋 Playlist · ${v.channel || ''}`;
  } else {
    m.textContent = [v.channel, v.duration ? fmtDur(v.duration) : '', v.views ? nf.format(v.views) + ' views' : '', v.year, v.live ? '🔴 live' : '', v.embeddable === false ? 'not embeddable' : ''].filter(Boolean).join(' · ');
  }
  const info = document.createElement('div'); info.className = 'info'; info.append(t, m);

  // Button
  const btn = document.createElement('button');
  const li = document.createElement('li');
  if (thumb) li.append(thumb);
  li.append(info, btn);

  if (!isPlaylist && v.in_library) {
    btn.textContent = '✓';
    btn.disabled = true;
    return li;
  }

  btn.textContent = isPlaylist ? 'Add all' : 'Add';
  btn.addEventListener('click', async () => {
    btn.disabled = true; btn.textContent = '…';
    const tags = $('#tags').value.split(',').map((x) => x.trim()).filter(Boolean);
    try {
      if (isPlaylist) {
        const r = await api('/add-playlist', {
          method: 'POST',
          body: JSON.stringify({ playlistId: v.id, tags }),
        });
        btn.textContent = `✓ ${r.added} added`;
        say(`Added ${r.added} of ${r.total} videos (${r.skipped} skipped).`, 'ok');
        // Broadcast each would be too many; just signal a reload
        broadcastAdd({ id: '__playlist__', title: v.title, channel: v.channel, duration: 0, tags });
      } else {
        const r = await api('/add', {
          method: 'POST',
          body: JSON.stringify({ id: v.id, title: v.title, channel: v.channel, duration: v.duration, tags }),
        });
        btn.textContent = '✓ added';
        showCaps(r.caps);
        say('');
        broadcastAdd(r.video);
      }
    } catch (e) {
      if (e.data?.caps) showCaps(e.data.caps);
      btn.textContent = e.data?.duplicate ? '✓' : (isPlaylist ? 'Add all' : 'Add');
      btn.disabled = !!e.data?.duplicate || (e.data?.caps && e.data.caps.adds_left <= 0);
      say(e.message, 'err');
    }
  });
  return li;
}

$('#searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  if (!cfg.base || !cfg.token) { $('#settings').hidden = false; return say('Set your server address and password first.', 'err'); }
  say('Searching…');
  $('#results').replaceChildren();
  try {
    const r = await api('/search?q=' + encodeURIComponent(q));
    showCaps(r.caps);
    say(r.results.length ? '' : 'Nothing found. Try different words.' + (r.debug ? ' [debug: ' + JSON.stringify(r.debug) + ']' : ''));
    $('#results').replaceChildren(...r.results.map(row));
  } catch (err) {
    if (err.data?.caps) showCaps(err.data.caps);
    say(err.message, 'err');
  }
});

$('#gear').addEventListener('click', () => { $('#settings').hidden = !$('#settings').hidden; });
$('#save').addEventListener('click', async () => {
  await chrome.storage.local.set({ base: $('#base').value.trim(), token: $('#token').value.trim() });
  await loadCfg();
  $('#settings').hidden = true;
  init();
});

async function init() {
  await loadCfg();
  if (!cfg.base || !cfg.token) { $('#settings').hidden = false; return say('Enter your Orion address and password to get started.'); }
  try {
    const s = await api('/status');
    showCaps(s.caps);
  } catch (e) {
    say(e.message, 'err');
  }
}
init();
