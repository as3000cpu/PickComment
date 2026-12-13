
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { youtubeAdapter } from './youtube.ts';

const env = process.env;

const apiKey = env.YOUTUBE_API_KEY?.trim() ?? '';
const postsEnabled = env.YOUTUBE_POSTS_ENABLED === 'true';
const port = Number(env.PORT ?? 8787);

const server = createApp({
  adapters: {
    youtube: youtubeAdapter({ apiKey, postsEnabled })
  },
  status: {
    youtube: Boolean(apiKey),
    youtubePosts: Boolean(apiKey) && postsEnabled
  },
  staticDir: fileURLToPath(new URL('../dist', import.meta.url)),
  trustProxy: env.TRUST_PROXY === 'true',
  perDayTotal: Number(env.DAILY_REQUEST_LIMIT ?? 9500)
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Community Picker running on port ${port}`);
});
