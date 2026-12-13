// Full browser run against the built site, with a local stand-in for the YouTube API.
// Usage: npm run build && npm run test:e2e [screenshot-folder]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../server/app.ts';
import { youtubeAdapter } from '../../server/youtube.ts';
import { fakeYouTube, VIDEO } from '../upstream.ts';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] ?? join(tmpdir(), 'picker-shots');
mkdirSync(shots, { recursive: true });

const yt = await fakeYouTube();
const server = createApp({
  adapters: { youtube: youtubeAdapter({ apiKey: 'test', postsEnabled: false, baseUrl: yt.url }) },
  status: { youtube: true, youtubePosts: false }, staticDir: fileURLToPath(new URL('../../dist', import.meta.url)), log: () => {}
});
await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const browser = await chromium.launch();
const problems: string[] = [];

async function open(options: object) {
  const context = await browser.newContext({ acceptDownloads: true, ...options });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e: Error) => problems.push(e.message));
  page.on('console', (m: any) => { if (m.type() === 'error') problems.push(m.text()); });
  return page;
}
const noSideScroll = async (page: any) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `sideways scroll at ${page.url()}`);
const shot = (page: any, name: string, fullPage = false) => page.screenshot({ path: join(shots, name + '.png'), fullPage });
const stat = (page: any, label: string) => page.locator('.stat', { hasText: label }).locator('b').first().textContent();
const save = async (page: any, button: string) => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
  return readFileSync(await d.path());
};

async function journey(label: string, options: object) {
  const page = await open(options);
  await page.goto(base);
  await noSideScroll(page);
  await shot(page, `${label}-landing`);
  await page.getByLabel('Post or video link').fill(`https://youtu.be/${VIDEO}`);
  await page.getByRole('button', { name: 'Get comments' }).click();
  await page.getByRole('button', { name: 'Get comments' }).click(); // Options page.
  await page.getByRole('heading', { name: 'Comments collected' }).waitFor();
  assert.equal(await stat(page, 'entries retrieved'), '251'); // 250 comments plus the one inline reply.
  assert.ok((await page.getByRole('status').textContent())!.includes('Matches'), 'completeness matches 253');
  await shot(page, `${label}-collect`);

  await page.getByRole('link', { name: 'Review entries' }).click();
  await page.getByRole('heading', { name: 'Entries' }).waitFor();
  assert.equal(await stat(page, 'eligible entries'), '200'); // 250 comments from 200 people; the reply is off.
  assert.equal(await stat(page, 'duplicates removed'), '50');
  await noSideScroll(page);
  await shot(page, `${label}-entries`);
  const rules = page.locator('details.rules');
  if (!await rules.evaluate((d: any) => d.open)) await rules.locator('summary').click();
  await page.getByLabel('Excluded usernames').fill('viewer1, @viewer2');
  await page.getByLabel('Excluded usernames').blur();
  assert.equal(await stat(page, 'eligible entries'), '198');
  await page.getByLabel('Include @viewer3', { exact: true }).first().click();
  // Unticking removes the person, not just the one comment.
  assert.equal(await stat(page, 'eligible entries'), '197');
  await page.getByLabel('Search names and comments', { exact: true }).fill('entry 42');
  await page.getByRole('button', { name: /@viewer42/ }).first().click();
  assert.match((await page.getByRole('dialog').getByRole('link', { name: 'View comment' }).getAttribute('href'))!, /&lc=t42$/);
  await page.getByRole('dialog').getByRole('button', { name: 'Exclude user' }).click();
  assert.equal(await stat(page, 'eligible entries'), '196');
  await page.reload();
  await page.getByRole('heading', { name: 'Entries' }).waitFor();
  assert.equal(await stat(page, 'eligible entries'), '196', 'rules survive a reload');

  await page.getByRole('link', { name: 'Choose winners' }).click();
  await page.getByLabel('Winners', { exact: true }).fill('101');
  assert.ok(await page.getByRole('button', { name: 'Draw winners' }).isDisabled());
  await page.getByLabel('Winners', { exact: true }).fill('3');
  await page.getByLabel('Backup winners').fill('2');
  await shot(page, `${label}-draw`);
  await page.getByRole('button', { name: 'Draw winners' }).dblclick();
  await page.getByRole('heading', { name: 'Ready to reveal' }).waitFor();
  assert.equal(await page.locator('.ticket').count(), 0);
  await page.getByRole('button', { name: 'Reveal winner 1 of 3' }).click();
  assert.equal(await page.locator('.ticket').count(), 1);
  await page.getByRole('button', { name: 'Reveal all' }).click();
  assert.equal(await page.locator('.ticket').count(), 3);
  await page.waitForTimeout(3000);
  await noSideScroll(page);
  await shot(page, `${label}-reveal`, true);

  const names = await page.locator('.ticket h2').allTextContents();
  assert.equal(new Set(names).size, 3);
  for (const n of names) assert.ok(!['@viewer1', '@viewer2', '@viewer3', '@viewer42'].includes(n), 'excluded user won');
  await page.getByRole('button', { name: 'Copy announcement' }).click();
  assert.ok((await page.evaluate(() => navigator.clipboard.readText())).includes(names[0]!));
  // Each winner's link must open that winner's own comment. YouTube itself is replaced by a blank page here.
  await page.context().route('https://www.youtube.com/**', (route: any) => route.fulfill({ contentType: 'text/html', body: '<p>stub</p>' }));
  const expected: string[] = [];
  for (let i = 0; i < 3; i++) {
    const ticket = page.locator('.ticket').nth(i);
    const n = (await ticket.locator('.quote').textContent())!.match(/^entry (\d+)$/)![1];
    const link = ticket.getByRole('link', { name: /View comment by/ });
    const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await tab.waitForLoadState();
    expected.push(`https://www.youtube.com/watch?v=${VIDEO}&lc=t${n}`);
    assert.equal(tab.url(), expected[i]);
    await tab.close();
  }
  const csv = (await save(page, 'Export results')).toString();
  assert.ok(csv.includes('comment_url') && expected.every(url => csv.includes(url)), 'export carries the comment links');
  assert.equal(csv.trim().split('\r\n').length, 6); // header, 3 winners, 2 backups
  assert.equal((await save(page, 'Export entry list')).toString().trim().split('\r\n').length, 197);
  const png = await save(page, 'Download image');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  writeFileSync(join(shots, `${label}-announcement.png`), png);

  await page.getByRole('button', { name: 'Replace' }).first().click();
  await page.getByRole('button', { name: 'Use backup' }).click();
  await page.getByText(`${names[0]} was replaced`).waitFor({ state: 'attached' });
  assert.notEqual((await page.locator('.ticket h2').first().textContent()), names[0]);

  await page.goto(base + '/history');
  await page.getByRole('heading', { name: 'Test video' }).waitFor();
  await noSideScroll(page);
  await shot(page, `${label}-history`);
  await page.goto(base + '/dashboard');
  await page.getByText('Recent giveaways').waitFor();
  assert.equal(await stat(page, 'winners'), '3');
  await shot(page, `${label}-dashboard`);
  console.log(`PASS ${label}: link to winners, comment links, exports, reroll and history`);
  return page;
}

try {
  const page = await journey('desktop', { viewport: { width: 1280, height: 800 } });

  // Import, with hostile content.
  await page.goto(base + '/new?platform=instagram');
  await page.getByLabel('Or type or paste a list').fill('@ann: <img src=x onerror=alert(1)>\n@bob: =HYPERLINK("x")\n@ann: again');
  await page.getByRole('button', { name: 'Import list' }).click();
  await page.getByRole('heading', { name: 'Entries' }).waitFor();
  assert.equal(await stat(page, 'eligible entries'), '2');
  assert.equal(await page.locator('.entries img').count(), 0);
  await page.getByRole('link', { name: 'Choose winners' }).click();
  await page.getByRole('button', { name: 'Draw winners' }).click();
  await page.getByRole('button', { name: /Reveal winner 1/ }).click();
  assert.equal(await page.getByRole('link', { name: /View comment/ }).count(), 0, 'no link is made up for imported rows');
  console.log('PASS pasted import; markup stays text');

  await page.goto(base + '/new');
  await page.getByRole('button', { name: 'Import a file instead' }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('username,comment\ncara,hi\ndan,yo\n') });
  await page.getByRole('heading', { name: 'Entries' }).waitFor();
  assert.equal(await stat(page, 'retrieved'), '2');
  console.log('PASS CSV file import');

  await page.goto(base);
  await page.getByLabel('Post or video link').fill('https://www.youtube.com/post/UgkxAbCdEf_123456');
  await page.getByText('approved for its pilot').first().waitFor();
  await page.getByRole('button', { name: 'Import entries' }).waitFor();
  console.log('PASS Community post link explains the limit and offers import');

  // Age the YouTube data by 31 days; opening the site must remove it.
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const r = indexedDB.open('community-picker');
    r.onsuccess = () => {
      const t = r.result.transaction('giveaways', 'readwrite'), s = t.objectStore('giveaways');
      s.getAll().onsuccess = (e: any) => e.target.result.filter((g: any) => g.source === 'youtube-api')
        .forEach((g: any) => s.put({ ...g, fetchedAt: new Date(Date.now() - 31 * 86400000).toISOString() }));
      t.oncomplete = () => done(); t.onerror = () => fail(t.error);
    };
  }));
  await page.goto(base + '/history');
  await page.getByText('Data expired').waitFor();
  const stored = await page.evaluate(() => new Promise<string>(done => {
    const r = indexedDB.open('community-picker');
    r.onsuccess = () => {
      const t = r.result.transaction(['giveaways', 'entries', 'draws', 'pools']);
      const all = ['giveaways', 'entries', 'draws', 'pools'].map(n => t.objectStore(n).getAll());
      t.oncomplete = () => done(JSON.stringify(all.map(a => a.result)));
    };
  }));
  assert.ok(!stored.includes('@viewer') && !stored.includes('Test channel'), 'no YouTube personal data remains');
  assert.ok(stored.includes('cara'), 'imported data is kept');
  console.log('PASS 30-day removal of YouTube data');

  await page.getByRole('button', { name: 'Delete' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.goto(base + '/settings');
  await page.getByLabel('Theme').selectOption('dark');
  await shot(page, 'desktop-settings-dark');
  await page.getByRole('button', { name: 'Delete all data' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await page.getByText('No giveaways yet').waitFor();
  await shot(page, 'desktop-empty-dark');
  console.log('PASS delete one, delete all, dark theme');

  await journey('phone', devices['Pixel 7']);

  // A failure partway through, then carry on from the saved position, with replies.
  const known = problems.length;
  yt.state.failLaterPages = true;
  const p = await open({});
  await p.goto(`${base}/new?url=${encodeURIComponent('https://youtu.be/' + VIDEO)}`);
  await p.getByLabel(/Also collect replies/).check();
  await p.getByRole('button', { name: 'Get comments' }).click();
  await p.getByRole('alert').waitFor({ timeout: 20_000 });
  assert.ok((await p.getByRole('alert').textContent())!.includes('incomplete'));
  assert.equal(await stat(p, 'entries retrieved'), '101');
  await p.reload(); // The position survives closing the page.
  await p.getByRole('alert').waitFor({ timeout: 20_000 });
  yt.state.failLaterPages = false;
  const before = yt.calls.filter(c => c === 'commentThreads').length;
  await p.getByRole('button', { name: 'Continue collecting' }).click();
  await p.getByRole('heading', { name: 'Comments collected' }).waitFor();
  assert.equal(yt.calls.filter(c => c === 'commentThreads').length - before, 2, 'resumes at page 2');
  assert.equal(await stat(p, 'entries retrieved'), '253');
  assert.ok((await p.getByRole('status').textContent())!.includes('Matches'));
  problems.length = known; // The 502 responses above are expected.
  console.log('PASS failure is reported, collection resumes, replies are collected');
  assert.deepEqual(problems, []);
  console.log('PASS no console errors or CSP violations');
} finally {
  if (problems.length) console.log(problems);
  await browser.close();
  server.close();
  yt.close();
}
