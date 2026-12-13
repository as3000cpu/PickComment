# Community Picker (web)

Giveaway winner picker. YouTube videos and Shorts by link; any platform by CSV or text import.

Each winner from a YouTube draw has a **View comment** link. Imported lists get one only when the file has real
YouTube comment IDs in an `id` column and the giveaway has the video or post link.

## Run it
Needs Node 22.18 or newer.

```bash
npm install
cp .env.example .env      # add YOUTUBE_API_KEY and a contact email
npm run build
node --env-file=.env server/main.ts     # http://127.0.0.1:8787
```

Development: `npm run dev:server` and `npm run dev` in two terminals.

Without a key the site still works with file imports.

### Getting a YouTube API key
In Google Cloud Console: create a project, enable **YouTube Data API v3**, create an API key, and restrict it to that
API (and to your server's IP address). One request reads up to 100 comments; the default quota is 10,000 a day.

## Deploy
Any host that runs a Node process (a VPS, Render, Railway, Fly.io). Build with `npm ci && npm run build`, start with
`npm start`, set the variables in `.env.example`, and serve over **HTTPS** (needed for the fingerprint and clipboard).
Set `HOST=0.0.0.0` and `TRUST_PROXY=true` behind the host's proxy. Rate limits are held in memory, so run one instance.
It will not work on static-only hosting.

## Tests
```bash
npm test                              # rules, draw, CSV, server
npm run build && npm run test:e2e     # browser journeys; needs Playwright with Chromium installed
```
Tests use a local stand-in for the YouTube API. It is used only by tests.

## Not done
Accounts, server database, shareable result pages, Instagram/Facebook sign-in, payments.
See `docs/AUDIT.md`.
