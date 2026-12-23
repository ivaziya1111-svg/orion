'use strict';

// ---------- "Create new account": a guided setup for your own Orion ----------
// Orion has no shared accounts: each person runs their own copy on their own free Cloudflare account, with
// their own YouTube key. This page walks someone through that in order, one step at a time, ticking each step
// off as it is done. Steps that happen on other sites are ticked by the person; the YouTube key and the
// finished site are checked for real.
// Uses h() and markEl() from app.js (only when called, so this file can load before it).
window.Setup = (function () {
  // The public repository the Deploy to Cloudflare button copies, e.g. 'https://github.com/you/orion'.
  // Set it in index.html: <meta name="orion-template" content="https://github.com/you/orion">
  const templateRepo = () => (document.querySelector('meta[name="orion-template"]')?.content || '').trim();

  const PROG_KEY = 'orion_setup';          // which steps are done (localStorage: survives closing the tab)
  const SECRET_KEY = 'orion_setup_secret'; // the key and password being set up (sessionStorage: this tab only)

  const read = (store, k) => { try { return JSON.parse(store.getItem(k) || '{}') || {}; } catch { return {}; } };
  const write = (store, k, v) => { try { store.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
  let done = read(localStorage, PROG_KEY);
  let secret = read(sessionStorage, SECRET_KEY);
  const setDone = (id, on) => { done = { ...done, [id]: !!on }; write(localStorage, PROG_KEY, done); };
  const setSecret = (patch) => { secret = { ...secret, ...patch }; write(sessionStorage, SECRET_KEY, secret); };

  const ICON = {
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  };
  const icon = (n) => svgIcon('', 'su-i', ICON[n]);

  const link = (href, label) => h('a', { class: 'btn su-link', href, target: '_blank', rel: 'noopener' }, label, icon('ext'));
  function copyBtn(get, label = 'Copy') {
    const b = h('button', { type: 'button', class: 'su-copy' }, icon('copy'), label);
    b.addEventListener('click', async () => {
      const v = get();
      if (!v) return;
      try { await navigator.clipboard.writeText(v); } catch {
        const t = h('textarea', {}, v); document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
      }
      b.replaceChildren(icon('check'), 'Copied');
      setTimeout(() => b.replaceChildren(icon('copy'), label), 1600);
    });
    return b;
  }
  const doneBtn = (id, label) => h('button', { type: 'button', class: 'primary su-done', onclick: () => { setDone(id, true); draw(); } }, icon('check'), label);
  const say = () => h('p', { class: 'msg su-msg', role: 'status', 'aria-live': 'polite' });
  const tell = (el, text, kind) => { el.textContent = text || ''; el.className = 'msg su-msg' + (kind ? ' ' + kind : ''); };
  const sub = (...items) => h('ol', { class: 'su-sub' }, items.map((x) => h('li', {}, x)));
  const b = (t) => h('b', {}, t);

  // readable, strong: 5 groups of 4 from an alphabet without look-alikes (about 98 bits)
  function makePassword() {
    const A = 'abcdefghjkmnpqrstuvwxyz23456789';
    const r = crypto.getRandomValues(new Uint32Array(20));
    return [...r].map((x, i) => A[x % A.length] + ((i % 4 === 3 && i < 19) ? '-' : '')).join('');
  }

  // ---------- the steps ----------
  const STEPS = [
    {
      id: 'github',
      title: 'Create a free GitHub account',
      why: 'GitHub keeps your copy of Orion. If you already have an account, just tick this step.',
      body: () => [
        sub(['Open GitHub and sign up with your email.'], ['Confirm the code GitHub emails you.']),
        h('div', { class: 'su-row' }, link('https://github.com/signup', 'Open GitHub sign-up'), doneBtn('github', 'I have a GitHub account')),
      ],
    },
    {
      id: 'cloudflare',
      title: 'Create a free Cloudflare account',
      why: 'Cloudflare runs your Orion on the internet, for free.',
      body: () => [
        sub(['Open Cloudflare and sign up with your email.'], ['Click the link in the email Cloudflare sends, to verify it.'],
          ['If Cloudflare asks what you want to do, you can skip it.']),
        h('div', { class: 'su-row' }, link('https://dash.cloudflare.com/sign-up', 'Open Cloudflare sign-up'), doneBtn('cloudflare', 'I have a Cloudflare account')),
      ],
    },
    {
      id: 'key',
      title: 'Get your YouTube key',
      why: 'Your own key gives you your own searches (about 100 a day, free). It takes about 5 minutes.',
      body: () => {
        const input = h('input', { type: 'text', class: 'su-input', placeholder: 'Paste your key here (starts with AIza…)', autocomplete: 'off', spellcheck: 'false', value: secret.key || '' });
        const msg = say();
        const check = h('button', { type: 'button', class: 'primary' }, 'Check key');
        check.addEventListener('click', async () => {
          const key = input.value.trim();
          if (!key) { tell(msg, 'Paste the key first.', 'err'); return; }
          check.disabled = true; tell(msg, 'Checking with YouTube…');
          const r = await checkKey(key);
          check.disabled = false;
          if (r.ok) { setSecret({ key }); setDone('key', true); draw(); return; }
          tell(msg, r.error, 'err');
        });
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') check.click(); });
        return [
          sub(
            ['Open ', b('Google Cloud'), ' and sign in with your Google account. Accept the terms if it asks.', h('div', {}, link('https://console.cloud.google.com/projectcreate', 'Open Google Cloud: new project'))],
            ['Make a project: type any name (like ', b('Orion'), ') and press ', b('Create'), '. Wait a few seconds until it is ready.'],
            ['Turn on YouTube for it: open this page, check your new project is selected at the top, and press ', b('Enable'), '.', h('div', {}, link('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'Open YouTube Data API v3'))],
            ['Make the key: open Credentials, press ', b('+ Create credentials'), ', choose ', b('API key'), ', and copy the key it shows.', h('div', {}, link('https://console.cloud.google.com/apis/credentials', 'Open Credentials'))],
            ['Paste the key below and press ', b('Check key'), '.']),
          h('div', { class: 'su-row su-field' }, input, check),
          msg,
        ];
      },
      doneNote: () => secret.key ? h('div', { class: 'su-row su-kept' }, h('span', { class: 'dim small' }, 'Key checked: ' + secret.key.slice(0, 6) + '…' + secret.key.slice(-4)), copyBtn(() => secret.key, 'Copy key')) : null,
    },
    {
      id: 'password',
      title: 'Choose your password',
      why: 'You will type this to open your Orion. Anyone who has it can use your library, so make it long.',
      body: () => {
        const input = h('input', { type: 'text', class: 'su-input su-pw', placeholder: 'At least 12 characters', autocomplete: 'off', spellcheck: 'false', value: secret.pw || '' });
        const make = h('button', { type: 'button' }, 'Make one for me');
        const saved = h('input', { type: 'checkbox', id: 'su-saved' });
        const msg = say();
        const go = h('button', { type: 'button', class: 'primary' }, icon('check'), 'Use this password');
        make.addEventListener('click', () => { input.value = makePassword(); setSecret({ pw: input.value }); });
        input.addEventListener('input', () => setSecret({ pw: input.value }));
        go.addEventListener('click', () => {
          const pw = input.value.trim();
          if (pw.length < 12) { tell(msg, 'Make it at least 12 characters, or press "Make one for me".', 'err'); return; }
          if (!saved.checked) { tell(msg, 'Save it somewhere first (notes app or password manager), then tick the box.', 'err'); return; }
          setSecret({ pw }); setDone('password', true); draw();
        });
        return [
          h('div', { class: 'su-row su-field' }, input, make, copyBtn(() => input.value.trim())),
          h('label', { class: 'su-check', for: 'su-saved' }, saved, 'I saved this password somewhere safe (a notes app or a password manager)'),
          h('div', { class: 'su-row' }, go),
          msg,
        ];
      },
      doneNote: () => secret.pw ? h('div', { class: 'su-row su-kept' }, h('span', { class: 'dim small' }, 'Password chosen'), copyBtn(() => secret.pw, 'Copy password')) : null,
    },
    {
      id: 'deploy',
      title: 'Create your Orion',
      why: 'Cloudflare copies Orion into your accounts and puts it online. This takes about 3 minutes.',
      body: () => {
        const repo = templateRepo();
        const url = repo ? 'https://deploy.workers.cloudflare.com/?url=' + encodeURIComponent(repo) : '';
        const lost = !secret.key || !secret.pw;
        return [
          h('div', { class: 'su-kit' },
            h('div', { class: 'su-kit-row' }, h('span', {}, b('YT_API_KEY'), h('span', { class: 'dim small' }, ' your YouTube key')), secret.key ? copyBtn(() => secret.key, 'Copy key') : h('span', { class: 'dim small' }, 'paste it from Google Cloud')),
            h('div', { class: 'su-kit-row' }, h('span', {}, b('API_TOKEN'), h('span', { class: 'dim small' }, ' your password')), secret.pw ? copyBtn(() => secret.pw, 'Copy password') : h('span', { class: 'dim small' }, 'paste it from where you saved it'))),
          lost ? h('p', { class: 'dim small' }, 'This tab was closed since, so the key and password are no longer kept here. Copy them from where you saved them.') : null,
          sub(
            ['Press ', b('Deploy to Cloudflare'), ' below. Sign in to Cloudflare, and connect GitHub when it asks.'],
            ['On the setup page, find ', b('YT_API_KEY'), ' and paste your YouTube key. Find ', b('API_TOKEN'), ' and paste your password. Leave everything else as it is.'],
            ['Press ', b('Create and deploy'), ' and wait until it says it is done.'],
            ['Copy your new address. It ends in ', b('.workers.dev'), '.']),
          url
            ? h('div', { class: 'su-row' }, h('a', { class: 'btn primary su-deploy', href: url, target: '_blank', rel: 'noopener' }, 'Deploy to Cloudflare', icon('ext')), doneBtn('deploy', 'It says it is deployed'))
            : h('p', { class: 'msg err' }, 'The deploy link is not set up on this site yet. Ask the person who shared Orion with you.'),
        ];
      },
    },
    {
      id: 'open',
      title: 'Open your Orion',
      why: 'Last step: check your new site works, then start using it.',
      body: () => {
        const input = h('input', { type: 'url', class: 'su-input', placeholder: 'https://orion.your-name.workers.dev', autocomplete: 'off', spellcheck: 'false', value: secret.site || '' });
        const msg = say();
        const check = h('button', { type: 'button', class: 'primary' }, 'Check my Orion');
        check.addEventListener('click', async () => {
          const site = normSite(input.value);
          if (!site) { tell(msg, 'Paste the address Cloudflare gave you.', 'err'); return; }
          input.value = site; check.disabled = true; tell(msg, 'Looking for your Orion…');
          const r = await checkSite(site, secret.pw);
          check.disabled = false;
          if (r.ok) {
            setSecret({ site });
            setDone('open', true);
            draw();
            return;
          }
          tell(msg, r.error, 'err');
        });
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') check.click(); });
        return [
          sub(['Paste your new address below and press ', b('Check my Orion'), '. A brand-new site can take a minute to start; if it fails, wait and try again.']),
          h('div', { class: 'su-row su-field' }, input, check),
          msg,
        ];
      },
    },
  ];

  // ---------- real checks ----------
  // a tiny YouTube request (1 quota unit) tells a working key from a wrong one or one without the API turned on
  async function checkKey(key) {
    if (!/^[A-Za-z0-9_-]{30,60}$/.test(key)) return { ok: false, error: 'That does not look like a YouTube key. It is about 39 characters and starts with "AIza".' };
    try {
      const r = await fetch('https://www.googleapis.com/youtube/v3/videos?part=id&id=dQw4w9WgXcQ&key=' + encodeURIComponent(key));
      if (r.ok) return { ok: true };
      const d = await r.json().catch(() => ({}));
      const reason = d?.error?.errors?.[0]?.reason || d?.error?.details?.[0]?.reason || '';
      const text = (d?.error?.message || '') + ' ' + reason;
      if (/API_KEY_INVALID|keyInvalid|not valid/i.test(text)) return { ok: false, error: 'Google says this key is not valid. Copy it again from the Credentials page (no spaces).' };
      if (/accessNotConfigured|SERVICE_DISABLED|has not been used|disabled/i.test(text)) return { ok: false, error: 'The key works, but YouTube is not turned on for its project yet. Do step 3 (press Enable), wait a minute, then check again.' };
      if (/referer|ipRefererBlocked|API_KEY_.*BLOCKED|blocked/i.test(text)) return { ok: false, error: 'This key is restricted so it can not be used here. In Credentials, edit the key and set "Application restrictions" to None.' };
      if (/quota/i.test(text)) return { ok: true };       // a real, working key that is just spent for today
      return { ok: false, error: 'YouTube said: ' + (d?.error?.message || 'error ' + r.status) };
    } catch {
      return { ok: false, error: 'Could not reach YouTube. Check your internet connection and try again.' };
    }
  }

  function normSite(v) {
    v = String(v || '').trim();
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    try { const u = new URL(v); return u.protocol + '//' + u.host; } catch { return ''; }
  }

  async function checkSite(site, pw) {
    let r;
    try {
      r = await fetch(site + '/api/status', { headers: pw ? { authorization: 'Bearer ' + pw } : {} });
    } catch {
      return { ok: false, error: 'Could not reach that address yet. Check it is the one ending in .workers.dev, wait a minute, and try again.' };
    }
    const d = await r.json().catch(() => null);
    if (r.ok && d && d.ok) return { ok: true, verified: true };
    if (r.status === 401 && d) {
      return pw ? { ok: false, error: 'Found your Orion, but it does not accept the password from step 4. In Cloudflare, open your Worker → Settings → Variables and Secrets, and set API_TOKEN to your password.' }
        : { ok: true, verified: false };
    }
    if (d && /API_TOKEN is not configured/.test(d.error || '')) return { ok: false, error: 'Your Orion is running but has no password. In Cloudflare, open your Worker → Settings → Variables and Secrets, and add API_TOKEN.' };
    return { ok: false, error: 'That address answered, but it does not look like Orion. Check you copied the .workers.dev address.' };
  }

  // ---------- page ----------
  let root = null;
  function draw() {
    if (!root || !root.isConnected) return;
    const first = STEPS.findIndex((s) => !done[s.id]);
    const count = STEPS.filter((s) => done[s.id]).length;
    const all = first === -1;
    const list = STEPS.map((s, i) => {
      const isDone = !!done[s.id], isNow = i === first, locked = !isDone && !isNow;
      const head = h('div', { class: 'su-head' },
        h('span', { class: 'su-num', 'aria-hidden': 'true' }, isDone ? icon('check') : locked ? icon('lock') : String(i + 1)),
        h('div', { class: 'su-title' }, h('h3', {}, s.title), h('p', { class: 'dim small' }, s.why)),
        isDone ? h('button', { type: 'button', class: 'su-redo', title: 'Do this step again', onclick: () => { for (const t of STEPS.slice(i)) setDone(t.id, false); draw(); } }, 'Redo') : null);
      return h('li', { class: 'su-step' + (isDone ? ' done' : '') + (isNow ? ' now' : '') + (locked ? ' locked' : ''), 'aria-current': isNow ? 'step' : false },
        head,
        isNow ? h('div', { class: 'su-body' }, ...[].concat(s.body()).filter(Boolean)) : null,
        isDone && s.doneNote ? h('div', { class: 'su-body su-after' }, s.doneNote()) : null);
    });

    const finish = all ? h('div', { class: 'su-finish' },
      h('h2', {}, 'Your Orion is ready'),
      h('p', { class: 'dim' }, 'Open it and log in with your password. Bookmark it, or on a phone use "Add to Home Screen".'),
      h('div', { class: 'su-row' },
        secret.site ? h('a', { class: 'btn primary su-deploy', href: secret.site + '/', target: '_blank', rel: 'noopener' }, 'Open my Orion', icon('ext')) : null,
        h('button', { type: 'button', onclick: () => { try { sessionStorage.removeItem(SECRET_KEY); localStorage.removeItem(PROG_KEY); } catch { /* ignore */ } done = {}; secret = {}; draw(); } }, 'Clear this setup')),
      h('p', { class: 'dim small' }, 'Your key and password were only kept in this browser tab while you set things up. "Clear this setup" removes them now.')) : null;

    root.replaceChildren(
      h('div', { class: 'su-top' },
        markEl(),
        h('h1', {}, 'Create your Orion'),
        h('p', { class: 'dim' }, 'Orion is not one shared website: you get your own private copy, free, that only you can open. Follow the steps in order. Each one ticks off when it is done.'),
        h('div', { class: 'su-progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(STEPS.length), 'aria-valuenow': String(count), 'aria-label': 'Setup progress' },
          h('i', { style: `width:${(count / STEPS.length) * 100}%` })),
        h('p', { class: 'dim small su-count' }, `${count} of ${STEPS.length} done`)),
      h('ol', { class: 'su-steps' }, list),
      ...(finish ? [finish] : []),
      h('p', { class: 'su-foot' }, h('a', { href: '#/' }, 'I already have an Orion: log in')));
    const now = root.querySelector('.su-step.now');
    if (now && root._last !== first) { root._last = first; if (first > 0) now.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  }

  function render(target) {
    document.title = 'Create your Orion';
    root = h('div', { class: 'setup' });
    target.replaceChildren(root);
    draw();
  }

  return { render };
})();
