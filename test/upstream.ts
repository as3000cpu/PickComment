// Stands in for the YouTube API in tests, answering in the documented response shape.
import { createServer } from 'node:http';

export const VIDEO = 'TESTvideo01';
const comment = (id: string, user: number, text: string, parentId?: string) => ({ id, snippet: {
  authorDisplayName: `@viewer${user}`, authorChannelId: { value: `UC${user}` }, authorChannelUrl: `http://www.youtube.com/@viewer${user}`,
  authorProfileImageUrl: '', textOriginal: text, publishedAt: new Date(Date.UTC(2026, 0, 1, 0, user)).toISOString(), ...(parentId ? { parentId } : {}) } });

/** 250 threads from 200 people. Thread 0 has 3 replies, only 1 of which is included inline. */
export async function fakeYouTube(options: { reported?: number; failFirst?: number } = {}) {
  let failures = options.failFirst ?? 0;
  const calls: string[] = [], keys: string[] = [];
  const state = { failLaterPages: false };
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    const q = url.searchParams;
    calls.push(url.pathname.slice(1));
    keys.push(String(req.headers['x-goog-api-key']));
    const send = (status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (failures > 0) { failures--; return send(503, {}); }
    if (url.pathname === '/videos') {
      if (q.get('id') !== VIDEO) return send(200, { items: [] });
      return send(200, { items: [{ snippet: { title: 'Test video', channelTitle: 'Test channel', channelId: 'UCowner' },
        statistics: { commentCount: String(options.reported ?? 253) } }] });
    }
    if (url.pathname === '/commentThreads') {
      if (q.get('videoId') === 'DISABLEDvid') return send(403, { error: { errors: [{ reason: 'commentsDisabled' }] } });
      const from = Number(q.get('pageToken') ?? 0);
      if (state.failLaterPages && from > 0) return send(500, {});
      const items = Array.from({ length: Math.min(100, 250 - from) }, (_, k) => {
        const i = from + k;
        return { snippet: { channelId: 'UCowner', totalReplyCount: i === 0 ? 3 : 0, topLevelComment: comment(`t${i}`, i % 200, `entry ${i}`) },
          ...(i === 0 ? { replies: { comments: [comment('t0.r0', 500, 'reply 0', 't0')] } } : {}) };
      });
      return send(200, { items, ...(from + 100 < 250 ? { nextPageToken: String(from + 100) } : {}) });
    }
    if (url.pathname === '/comments') return send(200, { items: [0, 1, 2].map(k => comment(`t0.r${k}`, 500 + k, `reply ${k}`, 't0')) });
    send(404, {});
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as any).port}`, calls, keys, state, close: () => server.close() };
}
