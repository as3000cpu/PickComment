import type { ContentRef, Entry } from '../shared/types.ts';
import { AdapterError, type Adapter, type Meta, type Page } from './adapter.ts';

interface Options { apiKey: string; postsEnabled: boolean; baseUrl?: string; sleep?: (ms: number) => Promise<void> }

function toEntry(comment: any, owner: string, replyCount = 0): Entry | null {
  const s = comment?.snippet;
  if (!s || !comment.id) return null;
  const name: string = s.authorDisplayName ?? '';
  const channel: string = s.authorChannelId?.value ?? '';
  if (!name && !channel) return null; // Never invent an author.
  return {
    id: comment.id,
    personKey: channel || name.toLocaleLowerCase(),
    name,
    profileUrl: s.authorChannelUrl?.replace(/^http:/, 'https:') ?? '',
    avatarUrl: s.authorProfileImageUrl ?? '',
    text: s.textOriginal ?? s.textDisplay ?? '',
    publishedAt: s.publishedAt ?? '',
    isReply: Boolean(s.parentId),
    isOwner: Boolean(channel) && channel === owner,
    replyCount
  };
}

export function youtubeAdapter(o: Options): Adapter {
  const base = o.baseUrl ?? 'https://www.googleapis.com/youtube/v3';
  const sleep = o.sleep ?? (ms => new Promise<void>(r => setTimeout(r, ms)));

  async function call(resource: string, params: Record<string, string>): Promise<any> {
    if (!o.apiKey) throw new AdapterError(503, 'NOT_CONFIGURED', 'This site has no YouTube API key yet. Import a CSV or text file instead.');
    const url = `${base}/${resource}?${new URLSearchParams(params)}`;
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        // The key travels in a header so it cannot end up in URL logs.
        res = await fetch(url, { headers: { 'x-goog-api-key': o.apiKey }, signal: AbortSignal.timeout(15_000) });
      } catch {
        if (attempt >= 3) throw new AdapterError(502, 'NETWORK', 'YouTube could not be reached. Try again.');
        await sleep(500 * 2 ** attempt); continue;
      }
      if (res.ok) return res.json();
      const body: any = await res.json().catch(() => null);
      const reason: string = body?.error?.errors?.[0]?.reason ?? '';
      if (res.status >= 500 && attempt < 3) { await sleep(500 * 2 ** attempt); continue; }
      if (reason === 'quotaExceeded' || reason === 'rateLimitExceeded' || res.status === 429)
        throw new AdapterError(429, 'QUOTA', 'The site’s YouTube quota is used up. It resets at midnight Pacific Time.');
      if (reason === 'commentsDisabled') throw new AdapterError(422, 'COMMENTS_DISABLED', 'Comments are turned off for this video.');
      if ('postId' in params && res.status === 403)
        throw new AdapterError(422, 'POST_ACCESS', 'YouTube refused access to this post’s comments. This needs a project approved for the posts pilot.');
      if (res.status === 404) throw new AdapterError(404, 'NOT_FOUND', 'YouTube could not find this. It may be private or deleted.');
      if (reason === 'keyInvalid' || reason === 'accessNotConfigured' || res.status === 401 || /API key/i.test(body?.error?.message ?? ''))
        throw new AdapterError(503, 'NOT_CONFIGURED', 'The site’s YouTube API key was rejected.');
      throw new AdapterError(502, 'UPSTREAM', `YouTube refused the request (${res.status}${reason ? ', ' + reason : ''}).`);
    }
  }

  function supported(ref: ContentRef) {
    if (ref.kind === 'post' && !o.postsEnabled)
      throw new AdapterError(422, 'UNSUPPORTED',
        'YouTube only gives Community post comments to projects approved for its pilot, and this site is not one. Import a CSV or text file instead.');
  }
  const target = (ref: ContentRef): Record<string, string> => ref.kind === 'post' ? { postId: ref.id } : { videoId: ref.id };

  return {
    async meta(ref): Promise<Meta> {
      supported(ref);
      if (ref.kind === 'post') return { title: 'Community post', channelTitle: '', channelId: '', reportedCount: null };
      const data = await call('videos', { part: 'snippet,statistics', id: ref.id });
      const video = data.items?.[0];
      if (!video) throw new AdapterError(404, 'NOT_FOUND', 'YouTube could not find this video. It may be private or deleted.');
      const count = video.statistics?.commentCount;
      return { title: video.snippet.title, channelTitle: video.snippet.channelTitle, channelId: video.snippet.channelId,
        reportedCount: count === undefined ? null : Number(count) };
    },

    async comments(ref, pageToken): Promise<Page> {
      supported(ref);
      const data = await call('commentThreads', { part: 'snippet,replies', maxResults: '100', order: 'time',
        textFormat: 'plainText', ...target(ref), ...(pageToken ? { pageToken } : {}) });
      const entries: Entry[] = [];
      const moreReplies: string[] = [];
      for (const thread of data.items ?? []) {
        const owner = thread.snippet?.channelId ?? '';
        const total = thread.snippet?.totalReplyCount ?? 0;
        const top = toEntry(thread.snippet?.topLevelComment, owner, total);
        if (top) entries.push(top);
        const inline = thread.replies?.comments ?? [];
        for (const reply of inline) { const e = toEntry(reply, owner); if (e) entries.push({ ...e, isReply: true }); }
        if (total > inline.length) moreReplies.push(thread.snippet.topLevelComment.id);
      }
      return { entries, nextPageToken: data.nextPageToken ?? '', moreReplies };
    },

    async replies(ref, parentId, pageToken, ownerId): Promise<Page> {
      supported(ref);
      const data = await call('comments', { part: 'snippet', parentId, maxResults: '100', textFormat: 'plainText',
        ...(pageToken ? { pageToken } : {}) });
      const entries = (data.items ?? []).map((c: any) => toEntry(c, ownerId))
        .filter(Boolean).map((e: Entry) => ({ ...e, isReply: true }));
      return { entries, nextPageToken: data.nextPageToken ?? '', moreReplies: [] };
    }
  };
}
