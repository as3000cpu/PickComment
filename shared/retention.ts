import type { DrawRecord, Giveaway } from './types.ts';

/** YouTube API policy III.E.4: stored API data must be deleted or refreshed within 30 days. */
export const RETENTION_DAYS = 30;
export const expiresAt = (g: Giveaway) => new Date(Date.parse(g.fetchedAt) + RETENTION_DAYS * 86_400_000);
export const isExpired = (g: Giveaway, now = new Date()) => g.source === 'youtube-api' && !g.expired && now >= expiresAt(g);

/** Keeps only what the organizer supplied and the app computed: link, dates, counts, fingerprint. */
export function redactGiveaway(g: Giveaway): Giveaway {
  return { ...g, expired: true, title: 'YouTube giveaway', channelTitle: '', reportedCount: null, note: '', cursor: null,
    excludedIds: [], rules: { ...g.rules, excludedUsers: [] } };
}
export function redactDraw(d: DrawRecord): DrawRecord {
  return { ...d, excludedIds: [], rules: { ...d.rules, excludedUsers: [] },
    picks: d.picks.map(p => ({ rank: p.rank, role: p.role, entry: { id: '', personKey: '', name: '', profileUrl: '',
      avatarUrl: '', text: '', publishedAt: '', isReply: false, isOwner: false, replyCount: 0 } })) };
}
