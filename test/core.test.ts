import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContentUrl } from '../shared/platforms.ts';
import { defaultRules, evaluate } from '../shared/filters.ts';
import { draw, poolHash, promoteBackup, randomInt } from '../shared/draw.ts';
import { importEntries, parseCsv, toCsv } from '../shared/csv.ts';
import { assess } from '../shared/collect.ts';
import { commentUrl } from '../shared/links.ts';
import { isExpired, redactDraw } from '../shared/retention.ts';
import type { Entry, Rules } from '../shared/types.ts';

// Test data only. None of this is imported by the app.
let n = 0;
const e = (name: string, text = '', extra: Partial<Entry> = {}): Entry => ({ id: `c${++n}`, personKey: name.toLowerCase(), name, text,
  profileUrl: '', avatarUrl: '', publishedAt: '', isReply: false, isOwner: false, replyCount: 0, ...extra });
const rules = (r: Partial<Rules> = {}) => ({ ...defaultRules(), ...r });

test('recognises supported links', () => {
  const id = 'dQw4w9WgXcQ';
  for (const [link, kind] of [[`https://www.youtube.com/watch?v=${id}&t=2`, 'video'], [`youtu.be/${id}`, 'video'],
    [`https://m.youtube.com/shorts/${id}`, 'short'], [`https://youtube.com/live/${id}`, 'video'],
    ['https://www.youtube.com/post/UgkxAbCdEf_123456', 'post'], ['https://youtube.com/@a/community?lb=UgkxAbCdEf_123456', 'post'],
    ['https://www.instagram.com/reel/Cabc123/', 'reel'], ['https://www.instagram.com/p/Cabc123/', 'post'],
    ['https://www.tiktok.com/@a/video/7123456789', 'video'], ['https://www.facebook.com/page/posts/123456', 'post']] as const)
    assert.equal(parseContentUrl(link)?.kind, kind, link);
});

test('rejects anything else', () => {
  for (const bad of ['', 'hello', 'javascript:alert(1)//youtube.com/', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'https://evil.com/?u=https://youtube.com/watch?v=dQw4w9WgXcQ', 'https://user@youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com:8080/watch?v=dQw4w9WgXcQ', 'https://youtube.com/watch?v=short', 'http://127.0.0.1/post/UgkxAbCdEf_123456'])
    assert.equal(parseContentUrl(bad), null, bad);
});

test('one entry per person keeps the earliest and explains every exclusion', () => {
  const all = [e('a', 'later', { publishedAt: '2026-01-02T00:00:00Z' }), e('a', 'first', { publishedAt: '2026-01-01T00:00:00Z' }),
    e('owner', 'hi', { isOwner: true }), e('b', 'r', { isReply: true })];
  const r = evaluate(all, rules());
  assert.deepEqual(r.eligible.map(x => x.text), ['first']);
  assert.deepEqual(r.rows.map(x => x.reason), ['Already entered', null, 'Post owner', 'Reply']);
  assert.equal(r.duplicates, 1);
  assert.equal(evaluate(all, rules({ onePerPerson: false })).eligible.length, 2);
});

test('keywords, banned words, users, mentions, repeats, manual removal', () => {
  const all = [e('a', 'PICK me @xx @yy'), e('b', 'pick me spam @xx @yy'), e('@C', 'pick @xx @yy'), e('d', 'nope @xx @yy'),
    e('a', 'pick   me @xx @yy'), e('f', 'pick mail@xx.com @xx'), e('g', 'pick @xx @yy')];
  const r = evaluate(all, rules({ onePerPerson: false, keywords: ['pick'], excludedWords: ['SPAM'], excludedUsers: ['c'], minMentions: 2 }), [all[6]!.id]);
  assert.deepEqual(r.rows.map(x => x.reason), [null, 'Contains excluded word', 'Excluded user', 'Missing keyword',
    'Repeated comment', 'Not enough mentions', 'Removed by you']);
});

test('deadline excludes late and undated entries', () => {
  const all = [e('a', '', { publishedAt: '2026-01-01T00:00:00Z' }), e('b', '', { publishedAt: '2026-03-01T00:00:00Z' }), e('c')];
  assert.deepEqual(evaluate(all, rules({ before: '2026-02-01T00:00' })).eligible.map(x => x.name), ['a']);
});

test('draw gives one prize per person, fills backups, and stops when people run out', () => {
  const pool = Array.from({ length: 300 }, (_, i) => e(`p${i % 150}`));
  for (let k = 0; k < 50; k++) {
    const picks = draw(pool, { winners: 100, backups: 100, onePrizePerPerson: true });
    assert.equal(new Set(picks.map(p => p.entry.personKey)).size, picks.length);
    assert.equal(picks.length, 150);
    assert.equal(picks.filter(p => p.role === 'winner').length, 100);
  }
  const twice = draw([e('x'), e('x')], { winners: 2, backups: 0, onePrizePerPerson: false });
  assert.equal(new Set(twice.map(p => p.entry.id)).size, 2);
  assert.throws(() => draw(pool, { winners: 101, backups: 0, onePrizePerPerson: true }), RangeError);
  assert.throws(() => draw(pool, { winners: 1.5, backups: 0, onePrizePerPerson: true }), RangeError);
});

test('random numbers are unbiased', () => {
  const values = [0xffffffff, 7];
  assert.equal(randomInt(10, b => { b[0] = values.shift()!; }), 7, 'tail of the range is rejected');
  const hits = new Array(7).fill(0);
  for (let i = 0; i < 140_000; i++) hits[randomInt(7)]++;
  for (const h of hits) assert.ok(Math.abs(h - 20_000) < 900, String(hits));
});

test('promoting a backup keeps the removed winner on record', () => {
  const picks = draw([e('a'), e('b'), e('c')], { winners: 1, backups: 2, onePrizePerPerson: true });
  const after = promoteBackup(picks, 1);
  assert.equal(after.find(p => p.role === 'winner')!.entry.id, picks[1]!.entry.id);
  assert.equal(after.find(p => p.role === 'removed')!.entry.id, picks[0]!.entry.id);
});

test('pool fingerprint ignores order and notices changes', async () => {
  const a = e('a'), b = e('b');
  assert.equal(await poolHash([a, b]), await poolHash([b, a]));
  assert.notEqual(await poolHash([a, b]), await poolHash([a]));
  assert.match(await poolHash([a]), /^[0-9a-f]{64}$/);
});

test('CSV round trip and formula protection', () => {
  const csv = toCsv([['username', 'comment'], ['=cmd', 'say "hi",\nthere']]);
  assert.ok(csv.includes(`"'=cmd"`));
  assert.deepEqual(parseCsv(csv)[1], ["'=cmd", 'say "hi",\nthere']);
  assert.equal(importEntries(csv, 'x.csv').entries[0]!.name, '=cmd');
});

test('imports CSV, the Android export, and plain text', () => {
  const android = importEntries('name,handle,profile_url,comment,published\nfan,fan,javascript:alert(1),hello,1 day ago\n,,,x,\n', 'a.csv');
  assert.equal(android.entries.length, 1);
  assert.equal(android.skipped, 1);
  assert.equal(android.entries[0]!.profileUrl, '');
  assert.equal(android.entries[0]!.publishedAt, '');
  assert.equal(importEntries('User;Comment\nann;hi\n', 'e.csv').entries[0]!.text, 'hi');
  const txt = importEntries('@ann\nbob: me please\ncat\tyes\n\n', 'l.txt').entries;
  assert.deepEqual(txt.map(x => [x.personKey, x.text]), [['ann', ''], ['bob', 'me please'], ['cat', 'yes']]);
  assert.throws(() => importEntries('foo,bar\n1,2\n', 'z.csv'), /header/);
});

test('completeness is only claimed when the totals agree', () => {
  const top = [e('a', '', { replyCount: 2 }), e('b')];
  assert.equal(assess(top, 4, false).status, 'complete');
  assert.equal(assess(top, 5, false).status, 'partial');
  assert.equal(assess(top, 4, true).status, 'partial', 'replies were asked for but are not here');
  assert.equal(assess(top, null, false).status, 'unverified');
});

test('YouTube data expires after 30 days and is stripped', () => {
  const g = { source: 'youtube-api', expired: false, fetchedAt: '2026-01-01T00:00:00Z' } as any;
  assert.equal(isExpired(g, new Date('2026-01-30T00:00:00Z')), false);
  assert.equal(isExpired(g, new Date('2026-01-31T00:00:00Z')), true);
  assert.equal(isExpired({ ...g, source: 'import' }, new Date('2030-01-01')), false);
  const d = redactDraw({ rules: rules({ excludedUsers: ['z'] }), excludedIds: ['1'], picks: [{ rank: 1, role: 'winner', entry: e('secretname', 'secrettext') }] } as any);
  assert.ok(!JSON.stringify(d).includes('secret'));
});

test('links to a comment only when the ID can be trusted', () => {
  const real = 'UgzAbCdEfGhIjKlMnOp4AaABAg';
  const api = (url: string) => ({ url, source: 'youtube-api' as const });
  const imported = (url: string) => ({ url, source: 'import' as const });
  const video = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  assert.equal(commentUrl(api(video), { id: real }), `${video}&lc=${real}`);
  assert.equal(commentUrl(api(video), { id: `${real}.9xYz` }), `${video}&lc=${real}.9xYz`); // A reply.
  assert.equal(commentUrl(api('https://www.youtube.com/shorts/dQw4w9WgXcQ'), { id: real }), `${video}&lc=${real}`);
  assert.equal(commentUrl(imported('https://www.youtube.com/post/UgkxAbCdEf_123456'), { id: real }),
    `https://www.youtube.com/post/UgkxAbCdEf_123456?lc=${real}`);
  assert.equal(commentUrl(imported(video), { id: real }), `${video}&lc=${real}`);
  for (const id of ['row-1', '17', 'abc', '', 'Ug"><script>']) assert.equal(commentUrl(imported(video), { id }), null, id);
  assert.equal(commentUrl(api(video), { id: '' }), null); // Removed after 30 days.
  assert.equal(commentUrl(api(''), { id: real }), null);
  assert.equal(commentUrl(imported('https://www.instagram.com/p/abc123/'), { id: real }), null);
});
