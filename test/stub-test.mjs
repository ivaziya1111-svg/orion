// Tests /api/search with a stubbed YouTube Data API (no network, no real key).
import assert from 'node:assert/strict';
import { onRequestGet as search } from '../functions/api/search.js';
import { onRequestGet as musicGet, onRequestPost as musicPost } from '../functions/api/music.js';
import worker from '../src/worker.js';
import { extractId, parseISODuration } from '../lib/util.js';

const store = new Map([['videos', JSON.stringify([{ id: 'inlibrary01' }])]]);
const env = {
  YT_API_KEY: 'k',
  DAILY_SEARCH_CAP: '2',
  YT: {
    get: async (k, type) => (store.has(k) ? (type === 'json' ? JSON.parse(store.get(k)) : store.get(k)) : null),
    put: async (k, v) => void store.set(k, v),
  },
};

const calls = [];
globalThis.fetch = async (url) => {
  const u = String(url);
  calls.push(u);
  const ok = (body) => new Response(JSON.stringify(body), { status: 200 });
  if (u.includes('/search?')) {
    return ok({ items: ['longvideo01', 'shortvideo1', 'inlibrary01', 'noembed0001', 'livestream1'].map((id) => ({ id: { kind: 'youtube#video', videoId: id } })) });
  }
  const mk = (id, dur, extra = {}) => ({
    id,
    snippet: { title: 'T ' + id, channelTitle: 'Ch', publishedAt: '2024-05-01T00:00:00Z', liveBroadcastContent: 'none', ...extra.snippet },
    contentDetails: { duration: dur },
    statistics: { viewCount: '1234' },
    status: { embeddable: true, ...extra.status },
  });
  return ok({
    items: [
      mk('longvideo01', 'PT1H2M3S'),
      mk('shortvideo1', 'PT58S'),
      mk('inlibrary01', 'PT10M'),
      mk('noembed0001', 'PT10M', { status: { embeddable: false } }),
      mk('livestream1', 'PT10M', { snippet: { liveBroadcastContent: 'live' } }),
    ],
  });
};

const req = new Request('https://x/api/search?q=raft%20consensus');

let r = await (await search({ request: req, env })).json();
assert.deepEqual(r.results.map((v) => v.id), ['longvideo01', 'shortvideo1', 'inlibrary01', 'noembed0001', 'livestream1'], 'shows everything YouTube returned');
assert.equal(r.results[3].embeddable, false);
assert.equal(r.results[4].live, true);
assert.equal(r.results[0].duration, 3723);
assert.equal(r.results[2].in_library, true);
assert.equal(r.caps.searches_left, 1);

r = await (await search({ request: req, env })).json();
assert.equal(r.caps.searches_left, 0);

const locked = await search({ request: req, env });
assert.equal(locked.status, 429, 'third search is locked out');

// /api/music: save, no duplicates, remove
const post = (body) => musicPost({ request: new Request('https://x/api/music', { method: 'POST', body: JSON.stringify(body) }), env }).then((x) => x.json());
let m = await post({ action: 'add', id: 'song0000001', title: '  Song   One ', channel: 'Artist - Topic', duration: 200.7 });
assert.equal(m.track.title, 'Song One');
assert.equal(m.track.duration, 200);
m = await post({ action: 'add', id: 'song0000002', title: 'Song Two' });
assert.deepEqual(m.tracks.map((t) => t.id), ['song0000002', 'song0000001'], 'newest first');
m = await post({ action: 'add', id: 'song0000001', title: 'again' });
assert.equal(m.duplicate, true);
assert.equal(m.tracks.length, 2);
m = await post({ action: 'remove', id: 'song0000002' });
assert.deepEqual(m.tracks.map((t) => t.id), ['song0000001']);
assert.equal((await musicPost({ request: new Request('https://x/api/music', { method: 'POST', body: '{"action":"add","id":"bad"}' }), env })).status, 400);
assert.deepEqual((await (await musicGet({ env })).json()).tracks.map((t) => t.id), ['song0000001']);

// music search: Music category, songs only, "in library" means saved music
env.DAILY_SEARCH_CAP = '10';
calls.length = 0;
store.set('music', JSON.stringify([{ id: 'longvideo01' }]));
r = await (await search({ request: new Request('https://x/api/search?q=song&music=1'), env })).json();
const first = new URL(calls.find((u) => u.includes('/search?')));
assert.equal(first.searchParams.get('videoCategoryId'), '10');
assert.equal(first.searchParams.get('type'), 'video');
assert.equal(r.results.find((v) => v.id === 'longvideo01').in_library, true);
assert.equal(r.results.find((v) => v.id === 'inlibrary01').in_library, false, 'video queue does not count as saved music');

// Worker router: static files go to ASSETS, /api/* goes through the auth middleware to functions/api/<name>.js
{
  const wenv = { ...env, API_TOKEN: 'secret', ASSETS: { fetch: async (req) => new Response('asset ' + new URL(req.url).pathname) } };
  const ctx = { waitUntil() {} };
  const call = (path, init = {}) => worker.fetch(new Request('https://x' + path, init), wenv, ctx);
  const auth = { authorization: 'Bearer secret' };
  assert.equal(await (await call('/music.js')).text(), 'asset /music.js');
  assert.equal((await call('/api/list')).status, 401);
  const lr = await call('/api/list', { headers: auth });
  assert.equal(lr.status, 200);
  assert.ok(Array.isArray((await lr.json()).videos));
  assert.equal(lr.headers.get('access-control-allow-origin'), '*');
  assert.equal((await call('/api/music', { method: 'POST', headers: auth, body: JSON.stringify({ action: 'add', id: 'worker00001', title: 'W' }) })).status, 200);
  assert.equal((await call('/api/nope', { headers: auth })).status, 404);
  assert.equal((await call('/api/constructor', { headers: auth })).status, 404, 'no prototype keys as routes');
  assert.equal((await call('/api/list', { method: 'POST', headers: auth })).status, 405);
  assert.equal((await call('/api/list', { method: 'OPTIONS' })).status, 204);
}

assert.equal(extractId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5'), 'dQw4w9WgXcQ');
assert.equal(extractId('https://youtu.be/dQw4w9WgXcQ?si=x'), 'dQw4w9WgXcQ');
assert.equal(extractId('https://m.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(extractId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), null);
assert.equal(extractId('https://evil.com/watch?v=dQw4w9WgXcQ'), null);
assert.equal(parseISODuration('PT4M'), 240);

console.log('all stub tests passed');
