'use strict';

// "Glass" player skin. A from-scratch control layer for the Video.js + YouTube engine in app.js:
//   - the picture is NOT clickable, except a small hole in the middle where YouTube's own centre
//     button (play / pause / spinner) lives; a shield covers the rest so its title and logo links can't be hit
//   - a floating glass dock (scrub bar with frame preview, play, skip, volume, time, subtitles, speed, fullscreen)
//   - controls fade out while playing and come back on movement or touch
// Usage: const ui = GlassPlayer.attach(player, { duration }); ui.setBoard(board)
// To go back to the old Video.js skin: localStorage.setItem('yt_player', 'classic') and reload.
window.GlassPlayer = (function () {
  const ICONS = {
    play: '<path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.4-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" stroke="none"/>',
    back: '<path d="M6.86 6.87A8 8 0 1 0 12 5"/><path d="M12 1.8l-4 3.2 4 3.2z" fill="currentColor" stroke="none"/><text x="12" y="16.3" text-anchor="middle" font-size="7.4" font-weight="700" font-family="Arial,sans-serif" fill="currentColor" stroke="none">10</text>',
    fwd: '<path d="M17.14 6.87A8 8 0 1 1 12 5"/><path d="M12 1.8l4 3.2-4 3.2z" fill="currentColor" stroke="none"/><text x="12" y="16.3" text-anchor="middle" font-size="7.4" font-weight="700" font-family="Arial,sans-serif" fill="currentColor" stroke="none">10</text>',
    vol: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9a4 4 0 0 1 0 6M18.2 6.4a8 8 0 0 1 0 11.2"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    cc: '<rect x="3" y="5.5" width="18" height="13" rx="3.4"/><path d="M10.3 10.5a2.3 2.3 0 1 0 0 3M16.9 10.5a2.3 2.3 0 1 0 0 3"/>',
    fs: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    fsx: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  };
  const svg = (name, cls) => {
    const t = document.createElement('template');
    t.innerHTML = `<svg class="np-i ${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
    return t.content.firstChild;
  };
  const el = (tag, cls, attrs) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    return e;
  };
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const fmt = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    const p = (n) => String(n).padStart(2, '0');
    return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
  };

  function attach(pl, opts = {}) {
    const root = pl.el();
    root.classList.add('np-on');
    const wrapEl = root.closest('.playerwrap');
    if (wrapEl) wrapEl.classList.add('np-wrap');
    const cleanups = [];
    const on = (target, ev, fn, o) => { target.addEventListener(ev, fn, o); cleanups.push(() => target.removeEventListener(ev, fn, o)); };

    // ---------- build ----------
    const ui = el('div', 'np');
    const scrim = el('div', 'np-scrim');

    // Transparent shield over the whole picture except a hole in the middle (see player.css): the YouTube
    // iframe underneath takes clicks only there, so its own centre button works but its links can't be hit.
    const shield = el('div', 'np-shield');

    const dock = el('div', 'np-dock');
    const seek = el('div', 'np-seek', { role: 'slider', 'aria-label': 'Seek', tabindex: '-1' });
    const track = el('div', 'np-track');
    const buf = el('div', 'np-buf'), hov = el('div', 'np-hov'), played = el('div', 'np-played'), thumb = el('div', 'np-thumb');
    track.append(buf, hov, played, thumb);
    const prevFrame = el('div', 'np-prev-frame'), prevTime = el('div', 'np-prev-time');
    const prev = el('div', 'np-prev');
    prev.append(prevFrame, prevTime);
    seek.append(track, prev);

    const btn = (icon, label, cls) => {
      const b = el('button', 'np-b ' + (cls || ''), { type: 'button', 'aria-label': label, title: label });
      if (icon) b.append(svg(icon));
      return b;
    };
    const playBtn = btn('play', 'Play / pause', 'np-play');
    const backBtn = btn('back', 'Back 10 seconds', 'np-skip');
    const fwdBtn = btn('fwd', 'Forward 10 seconds', 'np-skip');

    const volBtn = btn('vol', 'Mute');
    const vol = el('input', 'np-vol', { type: 'range', min: '0', max: '1', step: '0.02', 'aria-label': 'Volume' });
    const volWrap = el('div', 'np-volw');
    volWrap.append(volBtn, vol);

    const timeEl = el('div', 'np-time');
    const spacer = el('div', 'np-spacer');
    const ccBtn = btn('cc', 'Subtitles', 'np-cc');
    const speedBtn = el('button', 'np-chip', { type: 'button', 'aria-label': 'Playback speed', title: 'Playback speed' });
    const fsBtn = btn('fs', 'Fullscreen');

    const row = el('div', 'np-row');
    row.append(playBtn, backBtn, fwdBtn, volWrap, timeEl, spacer, ccBtn, speedBtn, fsBtn);
    dock.append(seek, row);

    const menu = el('div', 'np-menu', { role: 'menu' });
    ui.append(scrim, shield, dock, menu);
    root.appendChild(ui);

    // ---------- state ----------
    let dragging = false, overDock = false, menuName = null;
    let board = null, K = 1, W = 0, H = 0;

    const dur = () => { const d = pl.duration(); return d > 0 && isFinite(d) ? d : (opts.duration || 0); };
    const setProgress = (f) => { played.style.width = f * 100 + '%'; thumb.style.left = f * 100 + '%'; };

    // ---------- idle (auto-hide) ----------
    const setIdle = (v) => { ui.classList.toggle('idle', v); root.classList.toggle('np-idle', v); };
    // Hiding is decided by a poll (see paint) from the time of the last interaction, playing or paused (so the
    // picture stays clear while you take notes), and there is no timer that can be skipped and never re-armed. `wake` shows the dock; `poke` only restarts the countdown (used for
    // play events, which must not bring a hidden dock back by themselves).
    const IDLE_MS = 2800;
    let lastActive = Date.now();
    const wake = () => { lastActive = Date.now(); if (ui.classList.contains('idle')) setIdle(false); render(); };
    const poke = () => { lastActive = Date.now(); };
    // A tap that merely REVEALS the hidden dock must not also press whatever button ends up under the finger:
    // the browser sends the click after touchend, by which time the dock is visible and would catch it.
    let wokeAt = 0;
    const wakeByTouch = () => { if (ui.classList.contains('idle')) wokeAt = Date.now(); wake(); };
    on(root, 'pointerdown', (e) => { if (e.pointerType === 'touch') wakeByTouch(); else wake(); }, { passive: true });
    on(root, 'touchstart', wakeByTouch, { passive: true });
    for (const ev of ['mousemove', 'keydown']) on(root, ev, wake, { passive: true });
    on(ui, 'click', (e) => { if (Date.now() - wokeAt < 700) { e.stopPropagation(); e.preventDefault(); } }, true);
    on(root, 'mouseleave', () => { lastActive = Date.now() - IDLE_MS + 700; });
    // "hovering the dock" only means something for a mouse; touch hover is unreliable (iOS can leave it stuck)
    on(dock, 'pointerenter', (e) => { if (e.pointerType === 'mouse') overDock = true; });
    on(dock, 'pointerleave', () => { overDock = false; poke(); });

    // ---------- render (cheap, called often) ----------
    function render() {
      const want = pl.paused() ? 'play' : 'pause';
      if (playBtn.dataset.i !== want) { playBtn.replaceChildren(svg(want)); playBtn.dataset.i = want; }
    }
    function paint() {
      const d = dur();
      if (!dragging) {
        const t = pl.currentTime() || 0;
        setProgress(d ? clamp(t / d) : 0);
        timeEl.replaceChildren(document.createTextNode(fmt(t)), Object.assign(el('b'), { textContent: ' / ' + fmt(d) }));
      }
      let b = 0; try { b = pl.bufferedPercent() || 0; } catch { /* not ready */ }
      buf.style.width = clamp(b) * 100 + '%';
      if (!ui.classList.contains('idle') && !menuName && !dragging && !overDock && Date.now() - lastActive > IDLE_MS) setIdle(true);
      render();
    }
    const iv = setInterval(paint, 200);
    cleanups.push(() => clearInterval(iv));

    // ---------- play / pause ----------
    const toggle = () => { try { if (pl.paused()) pl.play(); else pl.pause(); } catch { /* not ready */ } };
    on(playBtn, 'click', toggle);
    on(backBtn, 'click', () => skip(-10));
    on(fwdBtn, 'click', () => skip(10));
    function skip(delta) {
      const d = dur();
      let t = (pl.currentTime() || 0) + delta;
      if (d) t = Math.min(t, Math.max(0, d - 0.5));
      pl.currentTime(Math.max(0, t));
      wake();
    }

    for (const ev of ['pause', 'ended']) pl.on(ev, wake);      // stopped: show the controls briefly, then they hide as usual
    for (const ev of ['play', 'playing']) pl.on(ev, poke);     // started: just restart the countdown

    // ---------- scrub bar ----------
    const ratioAt = (x) => { const r = seek.getBoundingClientRect(); return clamp((x - r.left) / (r.width || 1)); };
    function showPrev(f) {
      const d = dur();
      if (!d) return;
      prevTime.textContent = fmt(f * d);
      const sw = seek.clientWidth;
      if (board && W) {
        const step = board.interval > 0 ? board.interval : d / board.count;
        const i = Math.min(board.count - 1, Math.floor((f * d) / step));
        const per = board.cols * board.rows, sheet = Math.floor(i / per), k = i % per;
        prevFrame.style.backgroundImage = `url("${board.urls[sheet]}")`;
        prevFrame.style.backgroundPosition = `${-(k % board.cols) * W}px ${-Math.floor(k / board.cols) * H}px`;
        prevFrame.style.display = 'block';
      } else prevFrame.style.display = 'none';
      const half = Math.max(W, 56) / 2 + 4;
      prev.style.left = clamp(f * sw, half, Math.max(half, sw - half)) + 'px';
      prev.classList.add('on');
    }
    const hidePrev = () => { prev.classList.remove('on'); hov.style.width = '0'; };
    function drag(e) {
      const f = ratioAt(e.clientX), d = dur();
      setProgress(f);
      timeEl.replaceChildren(document.createTextNode(fmt(f * d)), Object.assign(el('b'), { textContent: ' / ' + fmt(d) }));
      showPrev(f);
    }
    on(seek, 'pointerdown', (e) => {
      if (e.button > 0) return;
      dragging = true; ui.classList.add('drag');
      try { seek.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      drag(e);
    });
    on(seek, 'pointermove', (e) => {
      if (dragging) return drag(e);
      if (e.pointerType === 'mouse') { const f = ratioAt(e.clientX); hov.style.width = f * 100 + '%'; showPrev(f); }
    });
    const endDrag = (e, commit) => {
      if (!dragging) return;
      dragging = false; ui.classList.remove('drag'); hidePrev();
      const d = dur();
      if (commit && d) pl.currentTime(Math.min(ratioAt(e.clientX) * d, Math.max(0, d - 0.5)));
      wake();
    };
    on(seek, 'pointerup', (e) => endDrag(e, true));
    on(seek, 'pointercancel', (e) => endDrag(e, false));
    on(seek, 'pointerleave', () => { if (!dragging) hidePrev(); });

    // ---------- volume ----------
    const syncVol = () => {
      let m = false, v = 1; try { m = pl.muted(); v = pl.volume(); } catch { /* not ready */ }
      vol.value = m ? 0 : v;
      vol.style.setProperty('--v', (m ? 0 : v) * 100 + '%');
      volBtn.replaceChildren(svg(m || v === 0 ? 'mute' : 'vol'));
    };
    on(vol, 'input', () => { const v = +vol.value; try { pl.volume(v); pl.muted(v === 0); } catch { /* ignore */ } syncVol(); });
    on(volBtn, 'click', () => { try { pl.muted(!pl.muted()); if (!pl.muted() && pl.volume() === 0) pl.volume(0.6); } catch { /* ignore */ } syncVol(); });
    pl.on('volumechange', syncVol);
    syncVol();

    // ---------- fullscreen ----------
    on(fsBtn, 'click', () => { try { if (pl.isFullscreen()) pl.exitFullscreen(); else pl.requestFullscreen(); } catch { /* ignore */ } });
    pl.on('fullscreenchange', () => { fsBtn.replaceChildren(svg(pl.isFullscreen() ? 'fsx' : 'fs')); wake(); });

    // ---------- speed + subtitles menus ----------
    const sub = () => pl.ytSubs;
    function renderSpeed() { const r = pl.playbackRate(); speedBtn.textContent = (r === 1 ? '1' : r) + '×'; }
    renderSpeed();
    pl.on('ratechange', renderSpeed);

    function renderCC() {
      const s = sub();
      ccBtn.classList.toggle('on', !!(s && s.active));
      ccBtn.classList.toggle('dim', !!(s && s.state === 'none'));
    }
    const mrow = (label, val, onClick, o = {}) => {
      const r = el('div', 'np-mi' + (o.head ? ' head' : '') + (o.on ? ' on' : '') + (o.dim ? ' dim' : ''), { role: 'menuitem', tabindex: '0' });
      r.append(el('span'), el('span', 'np-mv'));
      r.firstChild.textContent = label;
      r.lastChild.textContent = o.on ? '✓' : (val || '');
      if (onClick) {
        on(r, 'click', (e) => { e.stopPropagation(); onClick(); });
        on(r, 'keydown', (e) => { if (e.key === 'Enter') onClick(); });
      }
      return r;
    };
    function renderMenu() {
      if (!menuName) return;
      const rows = [];
      if (menuName === 'speed') {
        rows.push(mrow('Playback speed', '', null, { head: true }));
        const cur = pl.playbackRate();
        (pl.playbackRates() || [0.5, 1, 1.5, 2]).forEach((r) => {
          rows.push(mrow(r === 1 ? 'Normal' : r + '×', '', () => { pl.playbackRate(r); closeMenu(); }, { on: r === cur }));
        });
      } else if (menuName === 'substyle') {
        const s = sub();
        rows.push(mrow('Subtitle style', '', null, { head: true }));
        for (const k of ['size', 'color', 'style']) rows.push(mrow({ size: 'Size', color: 'Color', style: 'Style' }[k], s.fmtLabel(k), () => s.fmtCycle(k)));
        const pick = el('input', 'yt-cpick', { type: 'color', value: s.fmt.custom, 'aria-label': 'Pick a colour' });
        on(pick, 'input', () => s.fmtCustom(pick.value, false));
        on(pick, 'change', () => s.fmtCustom(pick.value, true));
        on(pick, 'click', (e) => e.stopPropagation());
        const prow = mrow('Pick color', '', () => pick.click());
        prow.lastChild.replaceChildren(pick);
        rows.push(prow);
        rows.push(mrow('Reset', '', () => s.fmtReset()));
        rows.push(mrow('‹ Back', '', () => { menuName = 'subs'; renderMenu(); }));
      } else {
        const s = sub();
        rows.push(mrow('Subtitles', '', null, { head: true }));
        if (!s || s.state === 'loading') rows.push(mrow('Loading…', '', null, { dim: true }));
        else if (s.state === 'none') rows.push(mrow('Not available for this video', '', null, { dim: true }));
        else {
          rows.push(mrow('Off', '', () => { s.choose(null); closeMenu(); }, { on: !s.active && !s.loading }));
          s.tracks.forEach((t) => rows.push(mrow(t.label, s.loading === t ? '…' : '', () => { s.choose(t); closeMenu(); }, { on: s.active === t })));
          if (s.error) rows.push(mrow(s.error, '', null, { dim: true }));
        }
        if (s) rows.push(mrow('Appearance', '›', () => { menuName = 'substyle'; renderMenu(); }));
      }
      menu.replaceChildren(...rows);
    }
    function openMenu(name) {
      if (menuName === name) return closeMenu();
      menuName = name; renderMenu(); menu.classList.add('on'); wake();
    }
    function closeMenu() { menuName = null; menu.classList.remove('on'); wake(); }
    on(ccBtn, 'click', () => openMenu('subs'));
    on(speedBtn, 'click', () => openMenu('speed'));
    on(document, 'pointerdown', (e) => {
      if (menuName && !menu.contains(e.target) && !ccBtn.contains(e.target) && !speedBtn.contains(e.target)) closeMenu();
    }, true);
    on(document, 'keydown', (e) => { if (e.key === 'Escape' && menuName) closeMenu(); });

    const s0 = sub();
    if (s0) s0.onchange = () => { renderCC(); if (menuName === 'subs' || menuName === 'substyle') renderMenu(); };
    renderCC();

    // ---------- seek preview board ----------
    function setBoard(b) {
      if (!b || !b.urls || !b.urls.length) return;
      board = b;
      K = Math.min(1.6, 190 / b.w);
      W = Math.round(b.w * K); H = Math.round(b.h * K);
      prevFrame.style.cssText = `width:${W}px;height:${H}px;background-size:${b.cols * W}px ${b.rows * H}px`;
      b.urls.forEach((u) => { new Image().src = u; });
    }

    pl.on('dispose', () => { cleanups.forEach((f) => { try { f(); } catch { /* ignore */ } }); });
    wake(); paint();
    return { setBoard };
  }

  return { attach };
})();
