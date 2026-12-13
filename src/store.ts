// Everything is stored in this browser with IndexedDB. Nothing is uploaded.
import type { DrawRecord, Entry, Giveaway } from '../shared/types.ts';
import { isExpired, redactDraw, redactGiveaway } from '../shared/retention.ts';

type StoreName = 'giveaways' | 'entries' | 'draws' | 'pools';
let opening: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  return opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('community-picker', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('giveaways', { keyPath: 'id' });
      r.result.createObjectStore('entries', { keyPath: ['giveawayId', 'id'] }).createIndex('g', 'giveawayId');
      r.result.createObjectStore('draws', { keyPath: 'id' }).createIndex('g', 'giveawayId');
      r.result.createObjectStore('pools', { keyPath: 'drawId' }).createIndex('g', 'giveawayId');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opening = null; reject(new Error('This browser is blocking storage. Private windows can do this.')); };
  });
}

const request = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

async function transaction(stores: StoreName[], work: (t: IDBTransaction) => void, commitNow = true): Promise<void> {
  const t = (await db()).transaction(stores, 'readwrite');
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = t.onabort = () => reject(t.error ?? new Error('Saving failed. Storage may be full.'));
  });
  work(t);
  if (commitNow) t.commit?.(); // Do not wait for the event loop: the page may be closing.
  await done;
}

const read = async <T>(store: StoreName, run: (s: IDBObjectStore) => IDBRequest<T>) =>
  request(run((await db()).transaction(store).objectStore(store)));

export const getGiveaway = (id: string) => read<Giveaway | undefined>('giveaways', s => s.get(id));
export const listGiveaways = async () =>
  (await read<Giveaway[]>('giveaways', s => s.getAll())).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const saveGiveaway = (g: Giveaway) => transaction(['giveaways'], t => { t.objectStore('giveaways').put(g); });

export async function getEntries(giveawayId: string): Promise<Entry[]> {
  const rows = await read<(Entry & { giveawayId: string; order: number })[]>('entries', s => s.index('g').getAll(giveawayId));
  return rows.sort((a, b) => a.order - b.order).map(({ giveawayId: _g, order: _o, ...entry }) => entry);
}
/** The [giveaway, comment] key means the same comment can never be stored twice. */
export const saveEntries = (giveawayId: string, entries: Entry[], from: number) => transaction(['entries'], t => {
  const s = t.objectStore('entries');
  entries.forEach((e, i) => s.put({ ...e, giveawayId, order: from + i }));
});

export const listDraws = async (giveawayId?: string) =>
  (await read<DrawRecord[]>('draws', s => giveawayId ? s.index('g').getAll(giveawayId) : s.getAll()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const getDraw = (id: string) => read<DrawRecord | undefined>('draws', s => s.get(id));
export const getPool = async (drawId: string) =>
  (await read<{ entries: Entry[] } | undefined>('pools', s => s.get(drawId)))?.entries ?? [];
export const saveDraw = (d: DrawRecord, pool?: Entry[]) => transaction(['draws', 'pools'], t => {
  t.objectStore('draws').put(d);
  if (pool) t.objectStore('pools').put({ drawId: d.id, giveawayId: d.giveawayId, entries: pool });
});

function removeByGiveaway(t: IDBTransaction, store: 'entries' | 'draws' | 'pools', giveawayId: string) {
  t.objectStore(store).index('g').openCursor(giveawayId).onsuccess = event => {
    const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
    if (cursor) { cursor.delete(); cursor.continue(); }
  };
}
export const deleteGiveaway = (id: string) => transaction(['giveaways', 'entries', 'draws', 'pools'], t => {
  t.objectStore('giveaways').delete(id);
  removeByGiveaway(t, 'entries', id); removeByGiveaway(t, 'draws', id); removeByGiveaway(t, 'pools', id);
}, false);
export const deleteEverything = () => transaction(['giveaways', 'entries', 'draws', 'pools'], t => {
  (['giveaways', 'entries', 'draws', 'pools'] as const).forEach(s => t.objectStore(s).clear());
});

/** Removes YouTube data that has reached the 30-day limit. Runs when the site opens. */
export async function purgeExpired(now = new Date()): Promise<void> {
  for (const g of await listGiveaways()) {
    if (!isExpired(g, now)) continue;
    const draws = await listDraws(g.id);
    await transaction(['giveaways', 'entries', 'draws', 'pools'], t => {
      t.objectStore('giveaways').put(redactGiveaway(g));
      removeByGiveaway(t, 'entries', g.id); removeByGiveaway(t, 'pools', g.id);
      draws.forEach(d => t.objectStore('draws').put(redactDraw(d)));
    }, false);
  }
}
