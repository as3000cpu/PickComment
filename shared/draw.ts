import type { DrawSettings, Entry, Pick } from './types.ts';

export const MAX_WINNERS = 100;
export const MAX_BACKUPS = 100;
export type Fill = (buffer: Uint32Array<ArrayBuffer>) => void;
const secure: Fill = b => { crypto.getRandomValues(b); };

/** Uniform integer in [0, n). Rejects the tail of the 32-bit range so there is no modulo bias. */
export function randomInt(n: number, fill: Fill = secure): number {
  if (!Number.isInteger(n) || n < 1 || n > 0x1_0000_0000) throw new RangeError('n out of range');
  const limit = 0x1_0000_0000 - (0x1_0000_0000 % n);
  const b = new Uint32Array(1);
  do fill(b); while (b[0]! >= limit);
  return b[0]! % n;
}

/** Draws without replacement. Winners are drawn first, then backups in order. */
export function draw(pool: Entry[], s: DrawSettings, fill: Fill = secure, alreadyWon: Iterable<string> = []): Pick[] {
  if (!Number.isInteger(s.winners) || s.winners < 1 || s.winners > MAX_WINNERS) throw new RangeError(`Choose 1 to ${MAX_WINNERS} winners.`);
  if (!Number.isInteger(s.backups) || s.backups < 0 || s.backups > MAX_BACKUPS) throw new RangeError(`Choose 0 to ${MAX_BACKUPS} backups.`);
  const won = new Set(alreadyWon);
  const rest = pool.slice();
  const picks: Pick[] = [];
  while (picks.length < s.winners + s.backups && rest.length) {
    const i = randomInt(rest.length, fill);
    const entry = rest[i]!;
    rest[i] = rest.at(-1)!;
    rest.pop();
    if (s.onePrizePerPerson && won.has(entry.personKey)) continue;
    won.add(entry.personKey);
    const winner = picks.length < s.winners;
    picks.push({ rank: winner ? picks.length + 1 : picks.length - s.winners + 1, role: winner ? 'winner' : 'backup', entry });
  }
  return picks;
}

/** Replaces a winner with the next backup. The removed winner stays on record. */
export function promoteBackup(picks: Pick[], rank: number): Pick[] {
  const out = picks.find(p => p.role === 'winner' && p.rank === rank);
  const next = picks.filter(p => p.role === 'backup').sort((a, b) => a.rank - b.rank)[0];
  if (!out || !next) return picks;
  return picks.map(p => p === out ? { ...p, role: 'removed' } : p === next ? { ...p, role: 'winner', rank } : p);
}

/** SHA-256 of the sorted pool, so anyone holding the pool file can check it was the one drawn from. */
export async function poolHash(pool: Entry[]): Promise<string> {
  if (!globalThis.crypto?.subtle) return '';
  const lines = pool.map(e => JSON.stringify([e.id, e.personKey])).sort().join('\n');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lines));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
