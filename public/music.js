'use strict';

// ---------- Music: audio only, keeps playing while you move around the app ----------
// One YouTube player is created once and lives outside #app (invisible, see .mp-host in style.css), so page
// changes, which only replace #app, never touch it. The page shows no video: just the Music tab (your saved
// songs + a search) and a Spotify-style bar at the bottom with a scrub bar.
// Uses helpers from app.js (h, api, svgIcon, stopPlayer, TOKEN_KEY, $app), so it is loaded after it.
window.Music = (function () {
  const NOW_KEY = 'orion_music_now';   // queue, position, shuffle / repeat, so a reload picks up where you were
  const VOL_KEY = 'orion_music_vol';

  const M = {
    tracks: null,          // your saved songs (null = not loaded yet)
    tracksP: null,
    search: null,          // { q, results } of the last music search
    queue: [], i: -1, hist: [],
    shuffle: false, repeat: 'off',   // 'off' | 'all' | 'one'
    want: false,           // we asked to play (the play button shows pause)
    state: -1,             // YouTube player state
    loadedId: null,        // which song the YouTube player holds
    resumeAt: 0,           // where to start the current song when it is first loaded
    vol: 80, muted: false,
    yt: null, playerP: null,
    seekTarget: null, seekUntil: 0,
    errors: 0,
  };
  try { const v = JSON.parse(localStorage.getItem(VOL_KEY) || '{}'); if (v.vol >= 0 && v.vol <= 100) M.vol = v.vol; M.muted = !!v.muted; } catch { /* ignore */ }

  const cur = () => M.queue[M.i] || null;
  const fmt = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    const p = (n) => String(n).padStart(2, '0');
    return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
  };
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const art = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;   // mqdefault has no letterbox bars, so it crops cleanly to a square
  // display only: "Song (Official Music Video)" -> "Song", "Artist - Topic" -> "Artist"
  const tidy = (t) => String(t || '').replace(/\s*[([](?:official|lyrics?|audio|video|music video|visuali[sz]er|hd|4k|hq|mv)\b[^)\]]*[)\]]/gi, '').trim() || String(t || '');
  const tidyArtist = (c) => String(c || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/, '').trim();
  const isLocked = () => document.documentElement.classList.contains('locked') || !localStorage.getItem(TOKEN_KEY);

  const ICONS = {
    play: '<path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.4-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" stroke="none"/>',
    prev: '<path d="M6 5v14"/><path d="M19 5.8v12.4a.8.8 0 0 1-1.25.66L9.4 12.66a.8.8 0 0 1 0-1.32l9.35-6.2A.8.8 0 0 1 19 5.8z" fill="currentColor" stroke="none"/>',
    next: '<path d="M18 5v14"/><path d="M5 5.8v12.4a.8.8 0 0 0 1.25.66l9.35-6.2a.8.8 0 0 0 0-1.32L6.25 5.14A.8.8 0 0 0 5 5.8z" fill="currentColor" stroke="none"/>',
    shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
    repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    repeat1: '<path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10.5l1.5-1v5" stroke-width="1.8"/>',
    vol: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9a4 4 0 0 1 0 6M18.2 6.4a8 8 0 0 1 0 11.2"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    add: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    saved: '<circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none"/><path d="M8 12.4l2.8 2.8L16.2 9.6" stroke="#0b0b1a" stroke-width="2.4"/>',
    x: '<path d="M7 7l10 10M17 7L7 17"/>',
    note: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  };
  const icon = (name) => svgIcon('', 'mi', ICONS[name]);
  const setIcon = (btn, name) => { if (btn.dataset.i !== name) { btn.replaceChildren(icon(name)); btn.dataset.i = name; } };

  // ---------- your saved songs ----------
  function loadTracks(force) {
    if (M.tracks && !force) return Promise.resolve(M.tracks);
    if (!M.tracksP || force) {
      M.tracksP = api('/music').then((r) => { M.tracks = r.tracks || []; return M.tracks; })
        .finally(() => { M.tracksP = null; });
    }
    return M.tracksP;
  }
  const isSaved = (id) => !!(M.tracks && M.tracks.some((t) => t.id === id));
  async function setSaved(t, on) {
    const r = await api('/music', { method: 'POST', body: JSON.stringify(on
      ? { action: 'add', id: t.id, title: t.title, channel: t.channel, duration: t.duration }
      : { action: 'remove', id: t.id }) });
    M.tracks = r.tracks || [];
    paintSave();
    document.querySelectorAll('.trk[data-id="' + t.id + '"] .trk-act.save').forEach((b) => paintSaveBtn(b, on));
    return M.tracks;
  }

  // ---------- the hidden YouTube player ----------
  // videojs-youtube (index.html) already loads YouTube's iframe API; wait for it, and load it ourselves if it never shows.
  let apiP = null;
  function ytApi() {
    if (apiP) return apiP;
    apiP = new Promise((res, rej) => {
      const t0 = Date.now();
      let injected = false;
      (function poll() {
        if (window.YT && typeof YT.ready === 'function') { YT.ready(res); return; }
        if (!injected && Date.now() - t0 > 3000) {
          injected = true;
          document.head.append(Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api' }));
        }
        if (Date.now() - t0 > 15000) { apiP = null; rej(new Error("YouTube's player didn't load. Your browser may be blocking youtube.com.")); return; }
        setTimeout(poll, 100);
      })();
    });
    return apiP;
  }

  let host = null;
  function ensurePlayer() {
    if (M.playerP) return M.playerP;
    M.playerP = ytApi().then(() => new Promise((res) => {
      const slot = h('div', { id: 'mp-yt' });
      host = h('div', { class: 'mp-host', 'aria-hidden': 'true' },
        h('div', { class: 'mp-tapnote' }, 'Your browser wants one tap to start the sound. Press play here.'), slot);
      document.body.append(host);
      M.yt = new YT.Player(slot, {
        width: 240, height: 200,
        playerVars: { autoplay: 0, controls: 1, playsinline: 1, rel: 0, iv_load_policy: 3, disablekb: 1, fs: 0, modestbranding: 1 },
        events: {
          onReady: () => { applyVol(); res(M.yt); },
          onStateChange: (e) => onState(e.data),
          onError: (e) => onErr(e.data),
        },
      });
    })).catch((e) => { M.playerP = null; throw e; });
    return M.playerP;
  }
  const ytOk = () => !!(M.yt && typeof M.yt.getPlayerState === 'function');

  function onState(s) {
    M.state = s;
    if (s === 1) { M.want = true; M.errors = 0; showTap(false); }
    else if (s === 2) M.want = false;
    else if (s === 0) return ended();
    bar.classList.toggle('buffering', s === 3 && M.want);
    paintPlay(); paintRows(); session();
    if (s === 2) save();
  }
  function onErr(code) {
    const tr = cur();
    if (!tr) return;
    M.want = false; paintPlay();
    // 101 / 150: the uploader blocks playback on other sites; 100: removed or private
    note(code === 101 || code === 150 ? `"${tidy(tr.title)}" can't be played outside YouTube. Skipping.` : `Couldn't play "${tidy(tr.title)}". Skipping.`);
    M.errors++;
    if (M.errors >= Math.min(M.queue.length, 5)) { note('Stopped: several songs in a row would not play.'); return; }
    const id = tr.id;
    setTimeout(() => { if (cur() && cur().id === id) next(true); }, 1500);
  }
  function ended() {
    if (M.repeat === 'one') { seek(0); try { M.yt.playVideo(); } catch { /* ignore */ } return; }
    next(true);
  }

  // Some browsers (iPhone Safari above all) refuse to start sound in an embedded player unless the tap
  // lands inside it. If play was asked for and nothing started, show the player for one tap.
  let tapTimer = null;
  function armTapCheck() {
    clearTimeout(tapTimer);
    const id = cur() && cur().id;
    tapTimer = setTimeout(() => {
      if (M.want && cur() && cur().id === id && M.state !== 1 && M.state !== 3) showTap(true);
    }, 3500);
  }
  function showTap(on) { if (host) host.classList.toggle('tap', on); }

  // ---------- transport ----------
  async function start() {
    const tr = cur();
    if (!tr) return;
    M.want = true; paintPlay();
    let p;
    try { p = await ensurePlayer(); } catch (e) { M.want = false; paintPlay(); note(e.message); return; }
    if (cur() !== tr || !M.want) return;
    if (M.loadedId !== tr.id) {
      M.loadedId = tr.id;
      p.loadVideoById({ videoId: tr.id, startSeconds: Math.floor(M.resumeAt || 0) });
      M.resumeAt = 0;
    } else p.playVideo();
    armTapCheck();
  }
  function pause() {
    M.want = false;
    clearTimeout(tapTimer); showTap(false);
    if (ytOk()) { try { M.yt.pauseVideo(); } catch { /* ignore */ } }
    paintPlay(); paintRows(); save();
  }
  const toggle = () => (M.want ? pause() : start());

  // ✕ on the bar: stop, forget the queue (so a reload doesn't bring it back) and hide the bar
  function close() {
    M.want = false;
    clearTimeout(tapTimer); showTap(false);
    if (ytOk()) { try { M.yt.stopVideo(); } catch { /* ignore */ } }
    M.loadedId = null; M.queue = []; M.i = -1; M.hist = []; M.resumeAt = 0; M.errors = 0;
    try { localStorage.removeItem(NOW_KEY); } catch { /* ignore */ }
    show(false); paintRows();
    if (navigator.mediaSession) { try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } catch { /* ignore */ } }
  }

  function go(i, play) {
    if (i < 0 || i >= M.queue.length) return;
    M.i = i; M.resumeAt = 0;
    paintMeta(); paintRows(); save();
    if (play) start();
    else if (ytOk() && M.loadedId !== cur().id) { M.loadedId = cur().id; M.yt.cueVideoById({ videoId: cur().id }); M.want = false; paintPlay(); }
  }
  function nextIndex() {
    const n = M.queue.length;
    if (!n) return -1;
    if (M.shuffle && n > 1) { let j; do j = Math.floor(Math.random() * n); while (j === M.i); return j; }
    if (M.i + 1 < n) return M.i + 1;
    return M.repeat === 'all' ? 0 : -1;
  }
  function next(auto) {
    const j = nextIndex();
    if (j < 0) {                                // end of the queue
      if (auto) { M.want = false; paintPlay(); paintRows(); session(); }   // stays on the last song; play starts it over
      else { M.hist.push(M.i); go(0, M.want); }
      return;
    }
    M.hist.push(M.i); if (M.hist.length > 200) M.hist.shift();
    go(j, true);
  }
  function prev() {
    if (position() > 3 || M.queue.length < 2) { seek(0); return; }
    const j = M.hist.length ? M.hist.pop() : (M.i > 0 ? M.i - 1 : (M.repeat === 'all' ? M.queue.length - 1 : 0));
    go(j, true);
  }
  function playFrom(list, i, opts = {}) {
    if (!list.length) return;
    if (opts.shuffle != null) M.shuffle = !!opts.shuffle;
    M.queue = list.slice(); M.hist = []; M.errors = 0;
    show(true); paintModes();
    go(i, true);
  }

  // where the song is: YouTube's getCurrentTime() lags right after a seek, so report the target for a moment
  function position() {
    const tr = cur();
    if (!tr) return 0;
    if (!ytOk() || M.loadedId !== tr.id) return M.resumeAt || 0;
    let t = 0;
    try { t = M.yt.getCurrentTime() || 0; } catch { /* not ready */ }
    if (M.seekTarget != null) {
      if (Math.abs(t - M.seekTarget) < 1.5 || Date.now() > M.seekUntil) M.seekTarget = null;
      else return M.seekTarget;
    }
    return t;
  }
  function duration() {
    const tr = cur();
    if (!tr) return 0;
    if (ytOk() && M.loadedId === tr.id) { try { const d = M.yt.getDuration(); if (d > 0) return d; } catch { /* ignore */ } }
    return tr.duration || 0;
  }
  function seek(t) {
    const d = duration();
    t = Math.max(0, d ? Math.min(t, d - 0.5) : t);
    if (ytOk() && cur() && M.loadedId === cur().id) {
      M.seekTarget = t; M.seekUntil = Date.now() + 2500;
      try { M.yt.seekTo(t, true); } catch { /* ignore */ }
    } else M.resumeAt = t;           // not loaded yet: start there when play is pressed
    paintTime();
  }

  function applyVol() {
    if (!ytOk()) return;
    try { M.yt.setVolume(M.vol); if (M.muted || M.vol === 0) M.yt.mute(); else M.yt.unMute(); } catch { /* ignore */ }
  }
  function setVol(v, muted) {
    M.vol = Math.round(clamp(v, 0, 100)); M.muted = muted;
    applyVol(); paintVol();
    try { localStorage.setItem(VOL_KEY, JSON.stringify({ vol: M.vol, muted: M.muted })); } catch { /* ignore */ }
  }

  // ---------- remember the queue across reloads ----------
  function save() {
    try {
      const tr = cur();
      if (!tr) { localStorage.removeItem(NOW_KEY); return; }
      const from = Math.max(0, M.i - 100);
      const q = M.queue.slice(from, from + 400).map((t) => ({ id: t.id, title: t.title, channel: t.channel, duration: t.duration }));
      localStorage.setItem(NOW_KEY, JSON.stringify({ q, i: M.i - from, t: Math.floor(position()), shuffle: M.shuffle, repeat: M.repeat }));
    } catch { /* ignore */ }
  }
  function restore() {
    try {
      const s = JSON.parse(localStorage.getItem(NOW_KEY) || 'null');
      if (!s || !Array.isArray(s.q) || !s.q[s.i]) return;
      M.queue = s.q.filter((t) => t && /^[A-Za-z0-9_-]{11}$/.test(t.id));
      M.i = clamp(s.i, 0, M.queue.length - 1);
      M.resumeAt = Math.max(0, +s.t || 0);
      M.shuffle = !!s.shuffle;
      M.repeat = ['off', 'all', 'one'].includes(s.repeat) ? s.repeat : 'off';
    } catch { /* ignore */ }
  }

  // ---------- the bottom bar ----------
  const btn = (name, label, cls) => {
    const b = h('button', { type: 'button', class: 'mb-b ' + (cls || ''), 'aria-label': label, title: label });
    setIcon(b, name);
    return b;
  };
  const artEl = h('img', { class: 'mb-art', alt: '' });
  const titleEl = h('div', { class: 'mb-title' });
  const artistEl = h('div', { class: 'mb-artist' });
  const saveBtn = btn('add', 'Save to your music', 'mb-save');
  const shufBtn = btn('shuffle', 'Shuffle', 'mb-mode');
  const prevBtn = btn('prev', 'Previous');
  const playBtn = btn('play', 'Play', 'mb-play');
  const nextBtn = btn('next', 'Next');
  const repBtn = btn('repeat', 'Repeat', 'mb-mode');
  const curEl = h('span', { class: 'mb-t' }, '0:00');
  const durEl = h('span', { class: 'mb-t' }, '0:00');
  const bufEl = h('i', { class: 'mb-buf' });
  const playedEl = h('i', { class: 'mb-played' });
  const knob = h('i', { class: 'mb-knob' });
  const tip = h('span', { class: 'mb-tip' });
  const seekEl = h('div', { class: 'mb-seek', role: 'slider', tabindex: '0', 'aria-label': 'Seek', 'aria-valuemin': '0' },
    h('div', { class: 'mb-track' }, bufEl, playedEl, knob), tip);
  const volBtn = btn('vol', 'Mute', 'mb-volb');
  const closeBtn = btn('x', 'Close player', 'mb-close');
  const volEl = h('input', { class: 'mb-vol', type: 'range', min: '0', max: '100', step: '1', 'aria-label': 'Volume' });
  const noteEl = h('div', { class: 'mb-note', role: 'status', 'aria-live': 'polite' });

  const bar = h('div', { class: 'mbar', id: 'mbar', hidden: true, role: 'region', 'aria-label': 'Music player' },
    noteEl,
    h('div', { class: 'mb-left' },
      h('a', { class: 'mb-artlink', href: '#/music', 'aria-label': 'Open Music' }, artEl),
      h('div', { class: 'mb-meta' }, titleEl, artistEl),
      saveBtn),
    h('div', { class: 'mb-center' },
      h('div', { class: 'mb-ctrls' }, shufBtn, prevBtn, playBtn, nextBtn, repBtn),
      h('div', { class: 'mb-prog' }, curEl, seekEl, durEl)),
    h('div', { class: 'mb-right' }, volBtn, volEl, closeBtn));

  function show(on) {
    bar.hidden = !on;
    document.documentElement.classList.toggle('has-music', on);
  }
  let noteTimer = null;
  function note(text) {
    noteEl.textContent = text;
    noteEl.classList.add('on');
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => noteEl.classList.remove('on'), 3800);
  }

  function paintMeta() {
    const tr = cur();
    if (!tr) return show(false);
    show(true);
    if (artEl.dataset.id !== tr.id) { artEl.src = art(tr.id); artEl.dataset.id = tr.id; }
    titleEl.textContent = tidy(tr.title); titleEl.title = tr.title;
    artistEl.textContent = tidyArtist(tr.channel);
    paintSave(); paintPlay(); paintTime(); session(true);
  }
  function paintPlay() {
    setIcon(playBtn, M.want ? 'pause' : 'play');
    playBtn.setAttribute('aria-label', M.want ? 'Pause' : 'Play'); playBtn.title = M.want ? 'Pause' : 'Play';
    bar.classList.toggle('playing', M.want);
  }
  function paintModes() {
    shufBtn.classList.toggle('on', M.shuffle); shufBtn.setAttribute('aria-pressed', String(M.shuffle));
    setIcon(repBtn, M.repeat === 'one' ? 'repeat1' : 'repeat');
    repBtn.classList.toggle('on', M.repeat !== 'off');
    repBtn.title = { off: 'Repeat', all: 'Repeat all', one: 'Repeat this song' }[M.repeat];
  }
  function paintSaveBtn(b, on) {
    setIcon(b, on ? 'saved' : 'add');
    b.classList.toggle('on', on);
    b.title = on ? 'Remove from your music' : 'Save to your music';
    b.setAttribute('aria-label', b.title);
  }
  function paintSave() { const tr = cur(); if (tr) paintSaveBtn(saveBtn, isSaved(tr.id)); }
  function paintVol() {
    const v = M.muted ? 0 : M.vol;
    volEl.value = v; volEl.style.setProperty('--v', v + '%');
    setIcon(volBtn, v === 0 ? 'mute' : 'vol');
  }

  let dragging = false, dragF = 0;
  function paintTime() {
    const d = duration();
    const t = dragging ? dragF * d : position();
    const f = d ? clamp(t / d) : 0;
    playedEl.style.width = f * 100 + '%'; knob.style.left = f * 100 + '%';
    curEl.textContent = fmt(t); durEl.textContent = d ? fmt(d) : '-:--';
    seekEl.setAttribute('aria-valuemax', String(Math.floor(d)));
    seekEl.setAttribute('aria-valuenow', String(Math.floor(t)));
    seekEl.setAttribute('aria-valuetext', `${fmt(t)} of ${fmt(d)}`);
    let b = 0;
    if (ytOk() && cur() && M.loadedId === cur().id) { try { b = M.yt.getVideoLoadedFraction() || 0; } catch { /* ignore */ } }
    bufEl.style.width = clamp(b) * 100 + '%';
  }

  // song rows anywhere on the page follow the player (highlight + equalizer)
  function paintRows() {
    const id = cur() && cur().id;
    document.querySelectorAll('.trk').forEach((r) => {
      const on = r.dataset.id === id;
      r.classList.toggle('on', on);
      r.classList.toggle('playing', on && M.want);
    });
  }

  // lock screen / media keys / headphone buttons
  function session(meta) {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const tr = cur();
    try {
      if (meta && tr && typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({ title: tidy(tr.title), artist: tidyArtist(tr.channel), album: 'Orion',
          artwork: [{ src: art(tr.id), sizes: '320x180', type: 'image/jpeg' }, { src: `https://i.ytimg.com/vi/${tr.id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }] });
      }
      ms.playbackState = M.want ? 'playing' : 'paused';
    } catch { /* ignore */ }
  }
  if (navigator.mediaSession) {
    const set = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* unsupported */ } };
    set('play', () => start());
    set('pause', () => pause());
    set('previoustrack', () => prev());
    set('nexttrack', () => next(false));
    set('seekto', (e) => seek(e.seekTime));
    set('seekbackward', (e) => seek(position() - (e.seekOffset || 10)));
    set('seekforward', (e) => seek(position() + (e.seekOffset || 10)));
  }

  // controls
  playBtn.addEventListener('click', toggle);
  closeBtn.addEventListener('click', close);
  prevBtn.addEventListener('click', prev);
  nextBtn.addEventListener('click', () => next(false));
  shufBtn.addEventListener('click', () => { M.shuffle = !M.shuffle; paintModes(); save(); });
  repBtn.addEventListener('click', () => { M.repeat = { off: 'all', all: 'one', one: 'off' }[M.repeat]; paintModes(); save(); });
  saveBtn.addEventListener('click', async () => {
    const tr = cur();
    if (!tr) return;
    saveBtn.disabled = true;
    try {
      if (!M.tracks) await loadTracks();
      const on = !isSaved(tr.id);
      await setSaved(tr, on);
      note(on ? 'Saved to your music.' : 'Removed from your music.');
      if (/^#\/music\/?$/.test(location.hash)) renderMusic('library');
    } catch (e) { if (e.message !== 'unauthorized') note(e.message); }
    saveBtn.disabled = false;
  });
  volEl.addEventListener('input', () => setVol(+volEl.value, +volEl.value === 0));
  volBtn.addEventListener('click', () => setVol(M.vol || 60, !(M.muted || M.vol === 0)));

  // scrub bar: drag (mouse or finger) to pick a spot, it seeks when you let go; arrow keys step 5 s
  const ratioAt = (x) => { const r = seekEl.getBoundingClientRect(); return clamp((x - r.left) / (r.width || 1)); };
  const showTip = (f) => {
    const d = duration();
    if (!d) return;
    tip.textContent = fmt(f * d);
    tip.style.left = f * 100 + '%';
    tip.classList.add('on');
  };
  seekEl.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !cur()) return;
    dragging = true; bar.classList.add('drag');
    try { seekEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    dragF = ratioAt(e.clientX); showTip(dragF); paintTime();
  });
  seekEl.addEventListener('pointermove', (e) => {
    if (dragging) { dragF = ratioAt(e.clientX); showTip(dragF); paintTime(); }
    else if (e.pointerType === 'mouse') showTip(ratioAt(e.clientX));
  });
  const endDrag = (e, commit) => {
    if (!dragging) return;
    dragging = false; bar.classList.remove('drag'); tip.classList.remove('on');
    if (commit) seek(ratioAt(e.clientX) * duration());
  };
  seekEl.addEventListener('pointerup', (e) => endDrag(e, true));
  seekEl.addEventListener('pointercancel', (e) => endDrag(e, false));
  seekEl.addEventListener('pointerleave', () => { if (!dragging) tip.classList.remove('on'); });
  seekEl.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -5, ArrowRight: 5, ArrowDown: -5, ArrowUp: 5 }[e.key];
    if (step) { e.preventDefault(); seek(position() + step); }
    else if (e.key === 'Home') { e.preventDefault(); seek(0); }
  });

  // Space toggles the music outside the video page (where Space belongs to the video), unless typing or on a button
  document.addEventListener('keydown', (e) => {
    if (!cur() || bar.hidden || isLocked() || /^#\/watch\//.test(location.hash)) return;
    if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const el = e.target;
    if (el && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName) || el.isContentEditable || el.getAttribute('role'))) return;
    e.preventDefault();
    toggle();
  });

  // clock: progress every 250 ms, queue position saved every 5 s while playing
  let saveTick = 0;
  setInterval(() => {
    if (bar.hidden) return;
    paintTime();
    if (M.want && ++saveTick % 20 === 0) save();
    if (M.want && navigator.mediaSession && navigator.mediaSession.setPositionState) {
      const d = duration(), t = position();
      if (d > 0 && t <= d) { try { navigator.mediaSession.setPositionState({ duration: d, position: t, playbackRate: 1 }); } catch { /* ignore */ } }
    }
  }, 250);
  window.addEventListener('pagehide', save);

  // the bar sits above the phone tab bar; both heights are measured so the page can leave room for them
  const root = document.documentElement;
  const tabs = document.getElementById('tabs');
  const measure = () => {
    const fixed = tabs && getComputedStyle(tabs).position === 'fixed';
    root.style.setProperty('--tabs-h', (fixed ? tabs.offsetHeight : 0) + 'px');
    if (!bar.hidden) root.style.setProperty('--mbar-h', bar.offsetHeight + 'px');
  };
  if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(measure); ro.observe(bar); if (tabs) ro.observe(tabs); }
  window.addEventListener('resize', measure);

  document.body.append(bar);
  restore();
  paintVol(); paintModes();
  if (cur()) paintMeta();
  measure();

  // ---------- the Music page ----------
  function trackRow(list, i, opts) {
    const t = list[i];
    const open = () => {
      if (cur() && cur().id === t.id) { toggle(); return; }
      playFrom(list, i);
    };
    let act;
    if (opts.remove) {
      act = h('button', { type: 'button', class: 'trk-act', title: 'Remove from your music', 'aria-label': 'Remove from your music' }, icon('x'));
      act.addEventListener('click', async (e) => {
        e.stopPropagation();
        act.disabled = true;
        try { await setSaved(t, false); opts.onChange && opts.onChange(); }
        catch (err) { act.disabled = false; if (err.message !== 'unauthorized') note(err.message); }
      });
    } else {
      act = h('button', { type: 'button', class: 'trk-act save' });
      paintSaveBtn(act, isSaved(t.id));
      act.addEventListener('click', async (e) => {
        e.stopPropagation();
        act.disabled = true;
        try {
          if (!M.tracks) await loadTracks();
          const on = !isSaved(t.id);
          await setSaved(t, on);
          note(on ? 'Saved to your music.' : 'Removed from your music.');
        } catch (err) { if (err.message !== 'unauthorized') note(err.message); }
        act.disabled = false;
      });
    }
    const id = cur() && cur().id;
    return h('div', { class: 'trk' + (t.id === id ? ' on' : '') + (t.id === id && M.want ? ' playing' : ''),
        'data-id': t.id, tabindex: '0', onclick: open,
        onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); open(); } } },
      h('span', { class: 'trk-n' },
        h('span', { class: 'trk-i' }, String(i + 1)),
        h('span', { class: 'trk-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('span', { class: 'trk-p', 'aria-hidden': 'true' }, icon('play'))),
      h('img', { class: 'trk-art', src: art(t.id), loading: 'lazy', alt: '' }),
      h('div', { class: 'trk-meta' },
        h('div', { class: 'trk-t', title: t.title }, tidy(t.title)),
        h('div', { class: 'trk-a' }, tidyArtist(t.channel))),
      h('span', { class: 'trk-d' }, t.duration ? fmt(t.duration) : ''),
      act);
  }
  const trackList = (list, opts = {}) => h('div', { class: 'trks' }, list.map((_, i) => trackRow(list, i, opts)));

  function errorBox(text, retry) {
    return h('div', {}, h('p', { class: 'msg err' }, text), retry ? h('button', { type: 'button', onclick: retry }, 'Retry') : null);
  }

  async function drawLibrary(box) {
    if (!M.tracks) {
      box.replaceChildren(h('div', { class: 'empty' }, 'Loading…'));
      try { await loadTracks(); } catch (e) {
        if (e.message !== 'unauthorized' && box.isConnected) box.replaceChildren(errorBox('Could not load your music: ' + e.message, () => drawLibrary(box)));
        return;
      }
      if (!box.isConnected) return;
    }
    const list = M.tracks;
    if (!list.length) {
      box.replaceChildren(h('div', { class: 'empty mu-empty' }, icon('note'),
        h('p', {}, 'No songs saved yet.'),
        h('button', { type: 'button', class: 'primary', onclick: () => { location.hash = '#/music/search'; } }, 'Find something to play')));
      return;
    }
    const total = list.reduce((a, t) => a + (t.duration || 0), 0);
    box.replaceChildren(
      h('div', { class: 'mu-actions' },
        h('button', { type: 'button', class: 'primary', onclick: () => playFrom(list, 0, { shuffle: false }) }, icon('play'), 'Play'),
        h('button', { type: 'button', onclick: () => playFrom(list, Math.floor(Math.random() * list.length), { shuffle: true }) }, icon('shuffle'), 'Shuffle'),
        h('span', { class: 'dim small' }, `${list.length} song${list.length === 1 ? '' : 's'}${total ? ', ' + fmtLong(total) : ''}`)),
      trackList(list, { remove: true, onChange: () => drawLibrary(box) }));
  }
  const fmtLong = (s) => { const m = Math.round(s / 60), hh = Math.floor(m / 60); return hh ? `${hh} h ${m % 60} min` : `${m} min`; };

  async function drawSearch(box, q, fresh) {
    if (!q) {
      box.replaceChildren(h('p', { class: 'dim mu-hint' }, 'Search for a song, an artist or an album. Results play as audio only.'));
      return;
    }
    loadTracks().catch(() => {});                   // for the saved marks; not worth waiting for
    const draw = (results) => {
      const list = (results || []).filter((r) => r.kind === 'video' && !r.live && r.embeddable !== false)
        .map((r) => ({ id: r.id, title: r.title, channel: r.channel, duration: r.duration }));
      box.replaceChildren(
        h('div', { class: 'sec-head' }, h('h2', {}, `Songs for \u201c${q}\u201d`), h('span', { class: 'n' }, `${list.length}`)),
        list.length ? trackList(list) : h('p', { class: 'msg' }, 'Nothing found. Try different words.'));
      if (M.tracks === null) loadTracks().then(() => box.querySelectorAll('.trk').forEach((r) => {
        const b = r.querySelector('.trk-act.save'); if (b) paintSaveBtn(b, isSaved(r.dataset.id));
      })).catch(() => {});
    };
    if (!fresh && M.search && M.search.q === q) { draw(M.search.results); return; }
    const loading = h('div', { class: 'mu-loading', role: 'status' }, h('div', { class: 'spinner' }), 'Searching…');
    box.replaceChildren(loading);
    try {
      const r = await api('/search?music=1&q=' + encodeURIComponent(q));
      M.search = { q, results: r.results || [] };
      if (loading.isConnected) draw(M.search.results);
    } catch (e) {
      if (e.message !== 'unauthorized' && loading.isConnected) box.replaceChildren(errorBox(e.message, () => drawSearch(box, q, true)));
    }
  }

  function renderMusic(view, q = '', fresh = false) {
    stopPlayer();                                   // the video player; the music keeps going
    const isSearch = view === 'search';
    document.title = isSearch && q ? `${q} · Music · Orion` : 'Music · Orion';
    const tab = (label, on, hash) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(on),
      onclick: () => { if (location.hash !== hash) location.hash = hash; } }, label);
    const box = h('div', { class: 'mu-body' });
    const parts = [
      h('div', { class: 'page-head mu-head' },
        h('div', {},
          h('h1', { class: 'page-title' }, 'Music'),
          h('div', { class: 'page-sub' }, 'Sound only. It keeps playing while you browse the rest of Orion.')),
        h('div', { class: 'seg' },
          tab('Your music', !isSearch, '#/music'),
          tab('Search', isSearch, '#/music/search' + (M.search ? '/' + encodeURIComponent(M.search.q) : '')))),
    ];
    if (isSearch) {
      const input = h('input', { id: 'musicq', type: 'search', placeholder: 'Songs, artists, albums', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'Search music', value: q });
      const clear = h('button', { type: 'button', class: 'sp-clear', 'aria-label': 'Clear search' }, svgIcon('M6 6l12 12M18 6L6 18'));
      const form = h('form', { class: 'sp-form mu-form' + (q ? ' has-text' : ''), role: 'search' },
        svgIcon('', 'sp-lens', '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'), input, clear);
      const sync = () => form.classList.toggle('has-text', input.value.length > 0);
      input.addEventListener('input', sync);
      clear.addEventListener('click', () => { input.value = ''; sync(); input.focus(); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (!v) return;
        input.blur();
        const target = '#/music/search/' + encodeURIComponent(v);
        if (location.hash === target) renderMusic('search', v, true); else { M.search = null; location.hash = target; }
      });
      parts.push(form);
      $app.replaceChildren(...parts, box);
      if (!q) input.focus();
      drawSearch(box, q, fresh);
    } else {
      $app.replaceChildren(...parts, box);
      drawLibrary(box);
    }
  }

  return {
    render: renderMusic,
    pause,                                             // the video page pauses the music
    lock() { pause(); },
  };
})();
