import type { ContentRef, Platform } from './types.ts';

export interface PlatformInfo {
  id: Platform;
  name: string;
  /** 'api': comments can be fetched through an official API. 'import': bring a file. */
  method: 'api' | 'import';
  formats: string;
  explanation: string;
}

export const PLATFORMS: PlatformInfo[] = [
  { id: 'youtube', name: 'YouTube', method: 'api', formats: 'Videos and Shorts',
    explanation: 'Comments are read through the official YouTube Data API. Community post comments are limited to projects approved for YouTube’s pilot, so most sites need an import for posts.' },
  { id: 'instagram', name: 'Instagram', method: 'import', formats: 'Posts and Reels',
    explanation: 'Instagram’s API only reads comments on a professional account that signs in and grants access. That sign-in is not built yet, so import a list for now.' },
  { id: 'tiktok', name: 'TikTok', method: 'import', formats: 'Videos',
    explanation: 'TikTok offers its comment API only to approved non-commercial researchers. Import a list instead.' },
  { id: 'facebook', name: 'Facebook', method: 'import', formats: 'Page posts',
    explanation: 'Facebook’s API only reads comments on Pages whose manager signs in and grants access. That sign-in is not built yet, so import a list for now.' }
];

export const platformInfo = (id: Platform) => PLATFORMS.find(p => p.id === id)!;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const POST_ID = /^Ug[A-Za-z0-9_-]{10,80}$/;
const SLUG = /^[A-Za-z0-9_.-]{3,200}$/;

/** Recognises a link without ever requesting it. Returns null for anything unexpected. */
export function parseContentUrl(input: string): ContentRef | null {
  const token = input.trim().slice(0, 2000).split(/\s+/).find(t => /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}\//i.test(t));
  if (!token) return null;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(token) ? token : 'https://' + token); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  const path = url.pathname.split('/').filter(Boolean);
  const q = url.searchParams;
  const ref = (platform: Platform, kind: ContentRef['kind'], id: string, canonical: string): ContentRef =>
    ({ platform, kind, id, url: canonical });

  if (host === 'youtube.com' || host === 'youtu.be') {
    const video = (id: string | null | undefined, kind: 'video' | 'short' = 'video') =>
      id && VIDEO_ID.test(id)
        ? ref('youtube', kind, id, kind === 'short' ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`)
        : null;
    const post = (id: string | null | undefined) =>
      id && POST_ID.test(id) ? ref('youtube', 'post', id, `https://www.youtube.com/post/${id}`) : null;
    if (host === 'youtu.be') return video(path[0]);
    if (path[0] === 'watch') return video(q.get('v'));
    if (path[0] === 'shorts') return video(path[1], 'short');
    if (path[0] === 'live' || path[0] === 'embed') return video(path[1]);
    if (path[0] === 'post') return post(path[1]);
    if (path.at(-1) === 'community' || path.at(-1) === 'posts') return post(q.get('lb'));
    return null;
  }
  if (host === 'instagram.com') {
    const i = path.findIndex(p => p === 'p' || p === 'reel' || p === 'reels');
    const id = path[i + 1];
    if (i < 0 || !id || !SLUG.test(id)) return null;
    const kind = path[i] === 'p' ? 'post' : 'reel';
    return ref('instagram', kind, id, `https://www.instagram.com/${kind === 'post' ? 'p' : 'reel'}/${id}/`);
  }
  if (host === 'tiktok.com' || host === 'vm.tiktok.com') {
    const id = host === 'vm.tiktok.com' ? path[0] : path[1] === 'video' ? path[2] : undefined;
    return id && SLUG.test(id) ? ref('tiktok', 'video', id, url.origin + url.pathname) : null;
  }
  if (host === 'facebook.com' || host === 'fb.watch') {
    const known = host === 'fb.watch' || path.some(p => ['posts', 'videos', 'reel', 'permalink.php', 'watch', 'share'].includes(p));
    if (!known || path.length === 0) return null;
    const keep = q.get('story_fbid') || q.get('v');
    return ref('facebook', path.includes('reel') ? 'reel' : 'post', keep || path.at(-1)!,
      url.origin + url.pathname + (keep ? url.search : ''));
  }
  return null;
}
