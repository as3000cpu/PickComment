import type { Meta, Page } from '../server/adapter.ts';
import type { Entry, Giveaway } from '../shared/types.ts';
import { assess } from '../shared/collect.ts';
import { getEntries, saveEntries, saveGiveaway } from './store.ts';

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

export async function api<T>(payload: object, signal?: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch('/api/collect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal });
    } catch (e) {
      if (signal?.aborted) throw e;
      if (attempt >= 3) throw new ApiError('NETWORK', 'The connection failed. Check your network, then continue.');
      await new Promise(r => setTimeout(r, 1000 * attempt));
      continue;
    }
    const data = await res.json().catch(() => null);
    if (res.ok && data) return data as T;
    const wait = Number(res.headers.get('Retry-After'));
    if (data?.code === 'RATE_LIMITED' && wait > 0 && wait <= 60 && attempt < 4) {
      await new Promise(r => setTimeout(r, wait * 1000));
      continue;
    }
    throw new ApiError(data?.code ?? 'ERROR', data?.message ?? 'The server did not respond properly.');
  }
}

export interface Progress { entries: number; reported: number | null; message: string }

/** Reads page after page, saving each one and the position, so an interrupted run can continue. */
export async function collect(start: Giveaway, signal: AbortSignal, onProgress: (p: Progress) => void): Promise<Giveaway> {
  let g = { ...start, status: 'collecting' as const } as Giveaway;
  const known = new Map<string, Entry>((await getEntries(g.id)).map(e => [e.id, e]));
  const meta = await api<Meta>({ url: g.url, step: 'meta' }, signal);
  g = { ...g, title: meta.title, channelTitle: meta.channelTitle, reportedCount: meta.reportedCount,
    cursor: g.cursor ?? { pageToken: '', pagesDone: false, replyQueue: [], replyToken: '' } };

  const report = (message: string) => onProgress({ entries: known.size, reported: g.reportedCount, message });
  const keep = async (page: Page) => {
    signal.throwIfAborted();
    const fresh = page.entries.filter(e => !known.has(e.id));
    await saveEntries(g.id, fresh, known.size);
    fresh.forEach(e => known.set(e.id, e));
    g = { ...g, entryCount: known.size, peopleCount: new Set([...known.values()].map(e => e.personKey)).size,
      fetchedAt: g.fetchedAt || new Date().toISOString() };
  };

  report('Reading comments');
  while (!g.cursor!.pagesDone) {
    const used = g.cursor!.pageToken;
    const page = await api<Page>({ url: g.url, step: 'comments', pageToken: used }, signal);
    await keep(page);
    const stuck = page.nextPageToken !== '' && page.nextPageToken === used;
    g.cursor = { ...g.cursor!, pageToken: page.nextPageToken, pagesDone: !page.nextPageToken || stuck,
      replyQueue: g.withReplies ? [...g.cursor!.replyQueue, ...page.moreReplies] : [] };
    signal.throwIfAborted();
    await saveGiveaway(g);
    report('Reading comments');
  }
  while (g.cursor!.replyQueue.length) {
    const [parentId, ...rest] = g.cursor!.replyQueue;
    const page = await api<Page>({ url: g.url, step: 'replies', parentId, pageToken: g.cursor!.replyToken, ownerId: meta.channelId }, signal);
    await keep(page);
    g.cursor = { ...g.cursor!, replyToken: page.nextPageToken, replyQueue: page.nextPageToken ? g.cursor!.replyQueue : rest };
    signal.throwIfAborted();
    await saveGiveaway(g);
    report(`Reading replies, ${g.cursor!.replyQueue.length} threads left`);
  }
  const outcome = assess([...known.values()], g.reportedCount, g.withReplies);
  g = { ...g, ...outcome, cursor: null, fetchedAt: g.fetchedAt || new Date().toISOString() };
  await saveGiveaway(g);
  return g;
}
