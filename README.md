# Orion

A quiet, self-hosted YouTube library. Search and add videos on purpose, watch them without a feed or
recommendations, pick up where you left off, and listen to music in a player that keeps going while you browse.

Everyone runs their own copy on their own free Cloudflare account, with their own YouTube API key, so your
library, your password and your limits are yours alone.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/aneeshhmon-create/orion)

## Set up your own Orion (about 10 minutes)

You need a free [GitHub](https://github.com/signup) account and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.

### 1. Get a YouTube API key (5 minutes)
Orion searches YouTube with your own key, so you get your own daily quota (about 100 searches a day, free).

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (any name).
2. Go to **APIs & Services → Library**, find **YouTube Data API v3**, and press **Enable**.
3. Go to **APIs & Services → Credentials → Create credentials → API key**. Copy the key.
4. Optional but sensible: edit the key and under **API restrictions** pick **YouTube Data API v3** only.

### 2. Press the Deploy to Cloudflare button above
1. Sign in to Cloudflare and connect GitHub when asked. Cloudflare copies Orion into a new repository in your GitHub account.
2. On the setup page, fill in:
   - **API_TOKEN**: the password you'll use to open Orion. Make it long, for example the output of `openssl rand -hex 24`.
   - **YT_API_KEY**: the key from step 1.
3. Press **Create and deploy**. Cloudflare creates your storage, builds the site and gives you an address like
   `https://orion.your-name.workers.dev`.

### 3. Open it
Go to that address and enter your password. That's it.

**Optional:**
- **Your own domain:** Cloudflare dashboard → Workers & Pages → orion → Settings → Domains & Routes → Add → Custom domain (the domain must be on your Cloudflare account).
- **Daily caps:** how many videos you can add and searches you can run per day are set under `[vars]` in `wrangler.toml` (or in the dashboard under Settings → Variables and Secrets).
- **KV usage on the Stats page:** add the secrets `CF_ACCOUNT_ID` and `CF_API_TOKEN` (an API token with *Account Analytics: Read*) to see your daily storage writes against the free plan's limit.

## Chrome extension (optional)
A side panel for searching and adding videos while you browse.

1. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked**, and pick the `extension/` folder of your copy.
2. Click the toolbar icon (or press **Alt+Y**), open ⚙, and enter your Orion address and password.

## Getting updates
Your copy is a separate repository, not a fork. To pick up later changes to Orion, pull them into your copy:

```bash
git clone https://github.com/<you>/<your-copy> && cd <your-copy>
git pull https://github.com/aneeshhmon-create/orion main      # merge the latest Orion
git push                    # Cloudflare redeploys automatically
```

## Deploying by hand (without the button)
```bash
npm install
npx wrangler login
npx wrangler secret put API_TOKEN
npx wrangler secret put YT_API_KEY
npm run deploy                     # creates the KV storage on the first run
```

## Local development
```bash
npm install
cp .dev.vars.example .dev.vars     # set API_TOKEN and YT_API_KEY
npm run dev                        # http://localhost:8788 (restart after editing public/)
npm test                           # stubbed tests, no network
```

```
public/        the site (library, player, music, stats)
functions/api/ the API, one file per route
src/worker.js  the Worker: serves public/ and routes /api/* to functions/api/
lib/           shared helpers
extension/     Chrome side-panel extension
test/          stubbed tests
```

## Behavior worth knowing
- **Your data** (library, watch progress, saved music, stats) lives in a Cloudflare KV namespace in your account.
  KV's free plan allows about 1000 writes a day, which is plenty for one person.
- **Caps** are enforced by the server and reset at midnight in `TZ_NAME`.
- **Resume position** is saved on pause, at the end, every ~60 s while playing, and when you leave the page.
- **End of video** shows "Up next in your list" instead of YouTube's suggestions.
- **Music** plays through YouTube's embedded player with the picture hidden. It keeps playing as you move around
  Orion, but phones pause it when the screen locks or the browser goes to the background.
- Videos whose uploader disabled embedding show a message with a **Remove** button.
- Everything under `/api` needs `Authorization: Bearer <API_TOKEN>`; the site asks for the password once and keeps it in the browser.
- Orion uses YouTube's embedded player and the YouTube Data API. Use it with your own key and in line with
  [YouTube's Terms of Service](https://www.youtube.com/t/terms).
