import type { Entry } from './types.ts';
import { userToken } from './filters.ts';

export const MAX_IMPORT_ROWS = 50_000;
export const MAX_IMPORT_BYTES = 5_000_000;

/** Spreadsheet programs run cells starting with these as formulas, so they get a leading apostrophe. */
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;
export const toCsv = (rows: (string | number)[][]) => '﻿' + rows.map(r => r.map(v => cell(String(v))).join(',') + '\r\n').join('');
/** A leading @ would be treated as a formula, so names are exported without it. */
export const exportName = (name: string) => name.replace(/^@+/, '');

export function parseCsv(text: string, delimiter = sniff(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], value = '', quoted = false;
  const end = () => { row.push(value); if (row.some(v => v.trim())) rows.push(row); row = []; value = ''; };
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { value += '"'; i++; } else quoted = false; }
      else value += c;
    } else if (c === '"' && value === '') quoted = true;
    else if (c === delimiter) { row.push(value); value = ''; }
    else if (c === '\n') end();
    else if (c !== '\r') value += c;
  }
  end();
  return rows;
}

function sniff(text: string): string {
  const first = text.slice(0, text.indexOf('\n') + 1 || text.length);
  const count = (d: string) => first.split(d).length - 1;
  return [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]!;
}

const HEADERS = {
  name: ['username', 'name', 'user', 'author', 'handle', 'commenter', 'display name', 'author name'],
  text: ['comment', 'text', 'message', 'content', 'comment text'],
  id: ['id', 'comment id', 'comment_id', 'commentid'],
  date: ['date', 'published', 'published at', 'timestamp', 'time', 'created at'],
  url: ['profile_url', 'profile url', 'profile', 'url', 'link']
};

export interface Imported { entries: Entry[]; skipped: number; truncated: boolean }

function entry(n: number, name: string, text: string, id = '', date = '', url = ''): Entry {
  const clean = name.trim().slice(0, 200);
  const parsed = Date.parse(date);
  return {
    id: id.trim() || `row-${n}`, personKey: userToken(clean), name: clean,
    profileUrl: /^https:\/\//i.test(url.trim()) ? url.trim().slice(0, 500) : '', avatarUrl: '',
    text: text.slice(0, 10_000), publishedAt: Number.isNaN(parsed) ? '' : new Date(parsed).toISOString(),
    isReply: false, isOwner: false, replyCount: 0
  };
}

/** CSV with a header row, or plain text with one "username", "username: comment" or tab-separated pair per line. */
export function importEntries(content: string, fileName = ''): Imported {
  const unguard = (v = '') => v.replace(/^'(?=[=+\-@])/, '');
  let rows = parseCsv(content);
  const header = (rows[0] ?? []).map(h => h.trim().toLowerCase());
  const column = (names: string[]) => names.map(n => header.indexOf(n)).find(i => i >= 0) ?? -1;
  const nameAt = column(HEADERS.name);
  const out: Entry[] = [];
  const ids = new Set<string>();
  let skipped = 0, truncated = false;

  const add = (e: Entry) => {
    if (!e.personKey || ids.has(e.id)) { skipped++; return; }
    if (out.length >= MAX_IMPORT_ROWS) { truncated = true; return; }
    ids.add(e.id);
    out.push(e);
  };

  if (nameAt >= 0) {
    const [t, i, d, u] = [column(HEADERS.text), column(HEADERS.id), column(HEADERS.date), column(HEADERS.url)];
    rows.slice(1).forEach((r, n) => add(entry(n + 1, unguard(r[nameAt]), unguard(r[t]), r[i] ?? '', r[d] ?? '', r[u] ?? '')));
  } else if (/\.csv$/i.test(fileName)) {
    if (rows.some(r => r.length > 1)) throw new Error('This CSV needs a header row with a column named "username" or "name".');
    rows.forEach((r, n) => add(entry(n + 1, unguard(r[0]), '')));
  } else {
    content.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim()).forEach((line, n) => {
      const m = /^([^\t]{1,200}?)\t(.*)$/.exec(line) ?? /^([^:\t]{1,60}):\s+(.*)$/.exec(line);
      add(m ? entry(n + 1, m[1]!, m[2]!) : entry(n + 1, line, ''));
    });
  }
  return { entries: out, skipped, truncated };
}
