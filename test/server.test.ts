import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, type AppOptions } from '../server/app.ts';
import { youtubeAdapter } from '../server/youtube.ts';
import { fakeYouTube, VIDEO } from './upstream.ts';

const root = mkdtempSync(join(tmpdir(), 'cp-'));
const dist = join(root, 'dist');
mkdirSync(dist);
writeFileSync(join(root, 'secret.txt'), 'TOPSECRET');

async function start(o: { upstream?: Parameters<typeof fakeYouTube>[0]; key?: string; posts?: boolean; app?: Partial<AppOptions> } = {}) {
  const yt = await fakeYouTube(o.upstream);
  const logs: any[] = [];
  const server = createApp({
    adapters: { youtube: youtubeAdapter({ apiKey: o.key ?? 'SECRETKEY', postsEnabled: o.posts ?? false, baseUrl: yt.url, sleep: async () => {} }) },
    status: { youtube: true, youtubePosts: false }, staticDir: dist, log: l => logs.push(l), ...o.app
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  const collect = async (body: object, headers: Record<string, string> = {}) => {
    const res = await fetch(url + '/api/collect', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() as any, headers: res.headers };
  };
  return { url, collect, yt, logs, close: () => { server.close(); yt.close(); } };
}
const link = `https://www.youtube.com/watch?v=${VIDEO}`;

test('reads metadata, pages and replies; key stays on the server', async t => {
  const s = await start(); t.after(s.close);
  const meta = await s.collect({ url: link });
  assert.equal(meta.body.reportedCount, 253);
  const first = await s.collect({ url: link, step: 'comments' });
  assert.equal(first.body.entries.length, 101);
  assert.equal(first.body.nextPageToken, '100');
  assert.deepEqual(first.body.moreReplies, ['t0']);
  assert.ok(first.body.entries[0].profileUrl.startsWith('https://'));
  const replies = await s.collect({ url: link, step: 'replies', parentId: 't0', ownerId: meta.body.channelId });
  assert.equal(replies.body.entries.length, 3);
  assert.ok(replies.body.entries.every((e: any) => e.isReply));
  assert.equal(s.yt.keys[0], 'SECRETKEY');
  assert.ok(!JSON.stringify([meta.body, first.body, s.logs]).includes('SECRETKEY'));
  assert.ok(!JSON.stringify(s.logs).includes('viewer'), 'no names in logs');
});

test('retries server errors', async t => {
  const s = await start({ upstream: { failFirst: 2 } }); t.after(s.close);
  assert.equal((await s.collect({ url: link })).status, 200);
  assert.equal(s.yt.calls.length, 3);
});

test('refuses bad input and unsupported content without calling YouTube', async t => {
  const s = await start(); t.after(s.close);
  for (const [body, code] of [[{ url: 'http://169.254.169.254/' }, 'BAD_URL'], [{ url: link, step: 'x' }, 'BAD_REQUEST'],
    [{ url: link, step: 'comments', pageToken: 'a&key=b' }, 'BAD_REQUEST'], [{ url: 5 }, 'BAD_REQUEST'],
    [{ url: 'https://www.instagram.com/p/Cabc123/' }, 'UNSUPPORTED'], [{ url: 'https://youtube.com/post/UgkxAbCdEf_123456' }, 'UNSUPPORTED']] as const)
    assert.equal((await s.collect(body)).body.code, code, JSON.stringify(body));
  assert.equal(s.yt.calls.length, 0);
});

test('explains missing key, disabled comments and unknown videos', async t => {
  const s = await start(); t.after(s.close);
  assert.equal((await s.collect({ url: 'https://youtu.be/DISABLEDvid', step: 'comments' })).body.code, 'COMMENTS_DISABLED');
  assert.equal((await s.collect({ url: 'https://youtu.be/MISSINGvide' })).body.code, 'NOT_FOUND');
  const none = await start({ key: '' }); t.after(none.close);
  assert.equal((await none.collect({ url: link })).body.code, 'NOT_CONFIGURED');
});

test('rate limits each client and ignores forged forwarding headers', async t => {
  const s = await start({ app: { perMinute: 2 } }); t.after(s.close);
  await s.collect({ url: link }); await s.collect({ url: link });
  const third = await s.collect({ url: link }, { 'X-Forwarded-For': '1.2.3.4' });
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get('retry-after')) > 0);
});

test('serves only the built site, with security headers', async t => {
  writeFileSync(join(dist, 'index.html'), '<p>app</p>');
  const s = await start(); t.after(s.close);
  for (const path of ['/..%2fsecret.txt', '/%2e%2e%2fsecret.txt', '/assets/..%2f..%2fsecret.txt']) {
    const res = await fetch(s.url + path);
    assert.ok(!(await res.text()).includes('TOPSECRET'), path);
  }
  const page = await fetch(s.url + '/dashboard');
  assert.equal(await page.text(), '<p>app</p>');
  assert.match(page.headers.get('content-security-policy')!, /default-src 'self'/);
  assert.equal((await fetch(s.url + '/%E0%A4%A')).status, 400);
});
