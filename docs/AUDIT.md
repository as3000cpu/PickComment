# Audit, architecture and roadmap (December 2026)

## The existing Android app (kept, unchanged, in the parent folder)
Kotlin, no backend. Reads Community posts from the rendered page in a WebView, stores in SQLite, filters, draws, exports.

Reused here (ported to TypeScript): link parsing, filter and one-per-person rules, unbiased secure draw, CSV escaping,
completeness check, official API client.

Limitations found: page reading cannot run in a website and is likely against YouTube's Terms; never confirmed on a
real post; API key kept unencrypted in app preferences; no server, rate limiting or accounts; debug-signed only.

## Platform access
| Platform | Official comment access | Here |
|---|---|---|
| YouTube video, Shorts | Data API `commentThreads.list` with a key; 10,000 units/day | Built |
| YouTube Community post | `commentThreads.list?postId=`, approved pilot projects only | Built behind `YOUTUBE_POSTS_ENABLED`; import otherwise |
| Instagram | Professional account that grants access | Import. Needs OAuth and Meta review |
| Facebook | Page whose manager grants access | Import. Needs OAuth and Meta review |
| TikTok | Research API for eligible non-commercial researchers | Import only |

Sources: https://developers.google.com/youtube/v3/docs/commentThreads/list,
https://developers.google.com/youtube/terms/developer-policies,
https://developers.facebook.com/documentation/instagram-platform/comment-moderation,
https://developers.facebook.com/documentation/pages-api/comments-mentions,
https://developers.tiktok.com/products/research-api

## Architecture
`shared/` pure rules used by browser and server. `server/` Node HTTP server: static site plus one collection endpoint,
one adapter per platform (`server/adapter.ts`). `src/` React app; data in IndexedDB. The server stores nothing.

## Roadmap
1. Foundation, design system, landing: done.
2. YouTube and import, entries manager: done, not yet run against the live API.
3. Draw, backups, reveal, export, history: done.
4. Accounts, server database, sync, shareable result pages: not started.
5. Instagram and Facebook sign-in integrations: not started.
6. Production: security review, load test, real-device and Safari/Firefox testing, accessibility audit, SEO, legal review.

## Before public launch: YouTube compliance questions
- Developer policy limits aggregating API data and creating derived metrics. Participant totals and unique-person
  counts should be confirmed in a YouTube API compliance review.
- Stored YouTube data is removed 30 days after fetching, but only when the site is next opened in that browser.
- The Privacy and Terms pages are a starting draft, not legal advice.

## Monetisation
Not implemented. The server is the place for per-account limits once accounts exist.
