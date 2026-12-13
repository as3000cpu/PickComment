import type { Entry, Rules } from './types.ts';

export const defaultRules = (): Rules => ({
  onePerPerson: true, removeRepeats: true, includeReplies: false, excludeOwner: true,
  keywords: [], excludedUsers: [], excludedWords: [], minMentions: 0, after: '', before: ''
});

export const userToken = (s: string) => s.trim().replace(/^@+/, '').toLocaleLowerCase();
const squash = (s: string) => s.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
export const mentions = (text: string) => new Set((text.match(/(?<![\w.])@[\p{L}\p{N}._-]{2,}/gu) ?? []).map(userToken)).size;

export interface Row { entry: Entry; reason: string | null }
export interface Evaluation {
  rows: Row[];
  eligible: Entry[];
  total: number;
  people: number;
  eligiblePeople: number;
  duplicates: number;
}

/**
 * Decides for every comment whether it is a draw entry, and if not, why. With one entry per person,
 * the earliest qualifying comment is the one that counts.
 */
export function evaluate(entries: Entry[], rules: Rules, excludedIds: Iterable<string> = []): Evaluation {
  const removed = new Set(excludedIds);
  const blocked = new Set(rules.excludedUsers.map(userToken).filter(Boolean));
  const keywords = rules.keywords.map(k => k.trim().toLocaleLowerCase()).filter(Boolean);
  const banned = rules.excludedWords.map(k => k.trim().toLocaleLowerCase()).filter(Boolean);
  const after = rules.after ? Date.parse(rules.after) : NaN;
  const before = rules.before ? Date.parse(rules.before) : NaN;
  const blockedPeople = new Set(entries.filter(e => blocked.has(userToken(e.name))).map(e => e.personKey));

  const time = (e: Entry) => Date.parse(e.publishedAt) || Number.MAX_SAFE_INTEGER;
  const ordered = entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => time(a.entry) - time(b.entry) || a.index - b.index);

  const reasons = new Map<string, string | null>();
  const entered = new Set<string>();
  const texts = new Set<string>();
  let duplicates = 0;

  for (const { entry: e } of ordered) {
    const lower = e.text.toLocaleLowerCase();
    const at = Date.parse(e.publishedAt);
    let reason: string | null = null;
    if (removed.has(e.id)) reason = 'Removed by you';
    else if (e.isReply && !rules.includeReplies) reason = 'Reply';
    else if (e.isOwner && rules.excludeOwner) reason = 'Post owner';
    else if (blockedPeople.has(e.personKey)) reason = 'Excluded user';
    else if (keywords.length && !keywords.some(k => lower.includes(k))) reason = 'Missing keyword';
    else if (banned.some(w => lower.includes(w))) reason = 'Contains excluded word';
    else if (rules.minMentions > 0 && mentions(e.text) < rules.minMentions) reason = 'Not enough mentions';
    else if (!Number.isNaN(after) && !(at >= after)) reason = 'Before start date';
    else if (!Number.isNaN(before) && !(at <= before)) reason = 'After deadline';
    else {
      const repeat = e.personKey + '\n' + squash(e.text);
      if (rules.removeRepeats && squash(e.text) && texts.has(repeat)) { reason = 'Repeated comment'; duplicates++; }
      else if (rules.onePerPerson && entered.has(e.personKey)) { reason = 'Already entered'; duplicates++; }
      texts.add(repeat);
      if (!reason) entered.add(e.personKey);
    }
    reasons.set(e.id, reason);
  }

  const rows = entries.map(entry => ({ entry, reason: reasons.get(entry.id) ?? null }));
  const eligible = rows.filter(r => r.reason === null).map(r => r.entry);
  return {
    rows, eligible, total: entries.length, duplicates,
    people: new Set(entries.map(e => e.personKey)).size,
    eligiblePeople: new Set(eligible.map(e => e.personKey)).size
  };
}
