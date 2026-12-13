import type { Entry, Giveaway } from './types.ts';
import { parseContentUrl } from './platforms.ts';

const API_ID = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)?$/;
/** Imported rows may carry made-up or unrelated IDs, so only the shape of a real YouTube comment ID is accepted. */
const IMPORTED_ID = /^Ug[A-Za-z0-9_-]{20,}(\.[A-Za-z0-9_-]+)?$/;

/**
 * Link that opens one comment on YouTube ("lc" is the parameter YouTube's own comment links use).
 * Returns null when there is no trustworthy comment ID, so no link is guessed.
 */
export function commentUrl(g: Pick<Giveaway, 'url' | 'source'>, entry: Pick<Entry, 'id'>): string | null {
  const ref = parseContentUrl(g.url);
  if (ref?.platform !== 'youtube') return null;
  if (!(g.source === 'youtube-api' ? API_ID : IMPORTED_ID).test(entry.id)) return null;
  // The Shorts player does not highlight a linked comment, so Shorts open in the watch page.
  const page = ref.kind === 'post' ? `https://www.youtube.com/post/${ref.id}?` : `https://www.youtube.com/watch?v=${ref.id}&`;
  return `${page}lc=${encodeURIComponent(entry.id)}`;
}
