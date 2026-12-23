// Orion as a Cloudflare Worker: static files from the assets directory, and the API in functions/api/*.js,
// routed here the way Cloudflare Pages used to route them (file name = path, onRequestGet / onRequestPost / onRequest,
// with functions/api/_middleware.js in front of every /api request). The route files are unchanged.
import { json } from '../lib/util.js';
import { onRequest as middleware } from '../functions/api/_middleware.js';
import * as add from '../functions/api/add.js';
import * as addPlaylist from '../functions/api/add-playlist.js';
import * as aspect from '../functions/api/aspect.js';
import * as captions from '../functions/api/captions.js';
import * as channel from '../functions/api/channel.js';
import * as channelPlaylists from '../functions/api/channel-playlists.js';
import * as kvUsage from '../functions/api/kv-usage.js';
import * as list from '../functions/api/list.js';
import * as music from '../functions/api/music.js';
import * as progress from '../functions/api/progress.js';
import * as remove from '../functions/api/remove.js';
import * as removePlaylist from '../functions/api/remove-playlist.js';
import * as search from '../functions/api/search.js';
import * as stats from '../functions/api/stats.js';
import * as status from '../functions/api/status.js';
import * as stream from '../functions/api/stream.js';
import * as subs from '../functions/api/subs.js';
import * as tags from '../functions/api/tags.js';

export const ROUTES = {
  add, 'add-playlist': addPlaylist, aspect, captions, channel, 'channel-playlists': channelPlaylists,
  'kv-usage': kvUsage, list, music, progress, remove, 'remove-playlist': removePlaylist, search, stats,
  status, stream, subs, tags,
};

function handlerFor(mod, method) {
  const m = method === 'HEAD' ? 'Get' : method[0] + method.slice(1).toLowerCase();
  return mod['onRequest' + m] || mod.onRequest || null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    const mod = Object.hasOwn(ROUTES, url.pathname.slice(5)) ? ROUTES[url.pathname.slice(5)] : null;
    const context = { request, env, params: {}, data: {}, waitUntil: (p) => ctx.waitUntil(p) };
    const next = async () => {
      if (!mod) return json({ error: 'Not found.' }, 404);
      const handler = handlerFor(mod, request.method);
      if (!handler) return json({ error: 'Method not allowed.' }, 405);
      return handler(context);
    };
    return middleware({ ...context, next });
  },
};
