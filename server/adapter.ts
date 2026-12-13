import type { ContentRef, Entry } from '../shared/types.ts';

/** What a platform integration must provide. Add a platform by implementing this and registering it. */
export interface Adapter {
  meta(ref: ContentRef): Promise<Meta>;
  comments(ref: ContentRef, pageToken: string): Promise<Page>;
  replies(ref: ContentRef, parentId: string, pageToken: string, ownerId: string): Promise<Page>;
}
export interface Meta { title: string; channelTitle: string; channelId: string; reportedCount: number | null }
export interface Page { entries: Entry[]; nextPageToken: string; moreReplies: string[] }

/** An error whose message is safe to show to visitors. */
export class AdapterError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
