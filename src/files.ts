import type { DrawRecord, Giveaway, Pick } from '../shared/types.ts';
import { exportName, toCsv } from '../shared/csv.ts';
import { platformInfo } from '../shared/platforms.ts';
import { commentUrl } from '../shared/links.ts';

export function download(name: string, content: string | Blob, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type }) : content);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const stamp = (iso: string) => iso.slice(0, 16).replace(/[-:T]/g, '');
export const when = (iso: string) => iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
export const byRole = (d: DrawRecord, role: Pick['role']) => d.picks.filter(p => p.role === role).sort((a, b) => a.rank - b.rank);

export function resultsCsv(g: Giveaway, draws: DrawRecord[]) {
  return toCsv([
    ['platform', 'url', 'draw', 'drawn_at', 'eligible_entries', 'people', 'collection', 'pool_fingerprint', 'result', 'rank', 'username', 'comment', 'profile_url', 'comment_url'],
    ...draws.flatMap(d => d.picks.map(p => [g.platform, g.url, d.number, d.createdAt, d.poolSize, d.peopleCount, d.collectionStatus,
      d.poolHash, p.role, p.rank, exportName(p.entry.name), p.entry.text, p.entry.profileUrl, commentUrl(g, p.entry) ?? '']))
  ]);
}

export function announcement(g: Giveaway, d: DrawRecord) {
  const lines = byRole(d, 'winner').map(p => `${p.rank}. ${p.entry.name}`);
  return [`Winners of the ${platformInfo(g.platform).name} giveaway`, ...lines, '',
    `Drawn ${when(d.createdAt)} from ${d.poolSize} eligible entries.`, g.url].filter((l, i, all) => l || all[i - 1]).join('\n');
}

/** A 1080px wide image of the winner list, for posting. Text only, so it never depends on remote pictures. */
export async function announcementImage(g: Giveaway, d: DrawRecord): Promise<Blob> {
  await document.fonts.ready;
  const winners = byRole(d, 'winner');
  const columns = winners.length > 20 ? 3 : winners.length > 10 ? 2 : 1;
  const rows = Math.ceil(winners.length / columns);
  const rowHeight = columns === 1 ? 76 : 52;
  const canvas = Object.assign(document.createElement('canvas'), { width: 1080, height: 420 + rows * rowHeight });
  const c = canvas.getContext('2d')!;
  const display = '"Bricolage Grotesque Variable", system-ui, sans-serif';
  c.fillStyle = '#5b2bd9'; c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(48, 48, 984, canvas.height - 96, 32); c.fill();
  c.fillStyle = '#17131f'; c.font = `700 76px ${display}`;
  c.fillText(winners.length === 1 ? 'Our winner' : 'Our winners', 104, 168);
  c.fillStyle = '#5d586b'; c.font = '30px system-ui, sans-serif';
  c.fillText(`${platformInfo(g.platform).name} giveaway, ${d.poolSize} eligible entries`, 104, 220);
  const width = 872 / columns;
  winners.forEach((p, i) => {
    const x = 104 + Math.floor(i / rows) * width, y = 310 + (i % rows) * rowHeight;
    c.fillStyle = '#5b2bd9'; c.font = `700 ${columns === 1 ? 40 : 26}px ${display}`;
    c.fillText(String(p.rank), x, y);
    c.fillStyle = '#17131f'; c.font = `600 ${columns === 1 ? 40 : 26}px system-ui, sans-serif`;
    c.fillText(p.entry.name, x + (columns === 1 ? 72 : 48), y, width - (columns === 1 ? 90 : 62));
  });
  c.fillStyle = '#5d586b'; c.font = '26px system-ui, sans-serif';
  c.fillText(`Drawn ${when(d.createdAt)}`, 104, canvas.height - 104);
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Could not create the image.')), 'image/png'));
}
