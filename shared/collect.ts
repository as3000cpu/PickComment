import type { CollectionStatus, Entry } from './types.ts';

/**
 * Called once every page YouTube offered has been read. "complete" is only claimed when the number
 * of comments accounted for reaches YouTube's own total, which includes replies.
 */
export function assess(entries: Entry[], reported: number | null, withReplies: boolean): { status: CollectionStatus; note: string } {
  const top = entries.filter(e => !e.isReply);
  const replies = withReplies ? entries.length - top.length : top.reduce((n, e) => n + e.replyCount, 0);
  const found = top.length + replies;
  const summary = withReplies
    ? `${top.length} comments and ${replies} replies were read.`
    : `${top.length} comments were read; they report ${replies} replies, which were not collected.`;
  if (reported === null) return { status: 'unverified', note: `All pages were read. ${summary} YouTube gives no total to check this against.` };
  if (found >= reported) return { status: 'complete', note: `Matches YouTube’s total of ${reported}. ${summary}` };
  return {
    status: 'partial',
    note: `YouTube shows ${reported} comments but ${found} are accounted for. ${summary} Comments held for review, filtered or removed are not returned by the API.`
  };
}
