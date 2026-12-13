import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { parseContentUrl } from '../shared/platforms.ts';
import { AdapterError, type Adapter } from './adapter.ts';
import { rateLimiter } from './ratelimit.ts';

export interface AppOptions {
  adapters: { youtube: Adapter };
  status: { youtube: boolean; youtubePosts: boolean };
  staticDir: string;
  trustProxy?: boolean;
  perMinute?: number;
  perDayPerClient?: number;
  perDayTotal?: number;
  log?: (line: Record<string, unknown>) => void;
}

const HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https://*.ggpht.com https://*.googleusercontent.com; " +
    "style-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};
const TOKEN = /^[A-Za-z0-9_\-=.%]{0,2000}$/;
const ID = /^[A-Za-z0-9_\-.]{0,200}$/;

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new AdapterError(415, 'BAD_REQUEST', 'Send JSON.');
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 8_000) throw new AdapterError(413, 'BAD_REQUEST', 'Request too large.');
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* reported below */ }
  throw new AdapterError(400, 'BAD_REQUEST', 'Invalid JSON.');
}

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

export function createApp(o: AppOptions) {
  const minute = rateLimiter(o.perMinute ?? 120, 60_000);
  const clientDay = rateLimiter(o.perDayPerClient ?? 2_000, 86_400_000);
  const totalDay = rateLimiter(o.perDayTotal ?? 9_500, 86_400_000);
  const log = o.log ?? (line => console.log(JSON.stringify(line)));
  const root = resolve(o.staticDir);

  async function api(req: IncomingMessage, res: ServerResponse, path: string) {
    if (path === '/api/status' && req.method === 'GET') return json(res, 200, o.status);
    if (path !== '/api/collect' || req.method !== 'POST') return json(res, 404, { code: 'NOT_FOUND', message: 'No such endpoint.' });

    // Behind a proxy the last forwarded address is the one the proxy itself saw.
    const forwarded = o.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim() : '';
    const client = forwarded || req.socket.remoteAddress || 'unknown';
    const wait = minute(client);
    if (wait) { res.setHeader('Retry-After', wait); throw new AdapterError(429, 'RATE_LIMITED', `Too many requests. Wait ${wait} seconds.`); }

    const input = await body(req);
    const { url, step = 'meta', pageToken = '', parentId = '', ownerId = '' } = input as Record<string, string>;
    if (![url, step, pageToken, parentId, ownerId].every(v => typeof v === 'string') || url.length > 2000 ||
        !TOKEN.test(pageToken) || !ID.test(parentId) || !ID.test(ownerId) || !['meta', 'comments', 'replies'].includes(step) ||
        (step === 'replies' && !parentId))
      throw new AdapterError(400, 'BAD_REQUEST', 'Invalid request.');
    const ref = parseContentUrl(url);
    if (!ref) throw new AdapterError(400, 'BAD_URL', 'That is not a supported post or video link.');
    if (ref.platform !== 'youtube') throw new AdapterError(422, 'UNSUPPORTED', 'Comments for this platform have to be imported from a file.');
    if (clientDay(client) || totalDay('all')) throw new AdapterError(429, 'QUOTA', 'Today’s collection limit has been reached. Try again tomorrow.');

    const adapter = o.adapters[ref.platform];
    const result = step === 'meta' ? await adapter.meta(ref)
      : step === 'comments' ? await adapter.comments(ref, pageToken)
      : await adapter.replies(ref, parentId, pageToken, ownerId);
    json(res, 200, result);
  }

  async function files(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEADERS); return res.end(); }
    let file = resolve(join(root, path));
    const inside = file === root || file.startsWith(root + sep);
    const isFile = inside && await stat(file).then(s => s.isFile(), () => false);
    if (!isFile) {
      if (extname(path)) { res.writeHead(404, HEADERS); return res.end('Not found'); }
      file = join(root, 'index.html'); // Client-side routes.
      if (!await stat(file).then(s => s.isFile(), () => false)) { res.writeHead(503, HEADERS); return res.end('Run "npm run build" first.'); }
    }
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  }

  return createServer(async (req, res) => {
    const started = Date.now();
    let path = '/';
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname);
      if (path.startsWith('/api/')) {
        // Paths and outcomes only: no comment text, names or keys are ever logged.
        res.on('finish', () => log({ at: new Date().toISOString(), path, status: res.statusCode, ms: Date.now() - started }));
        await api(req, res, path);
      } else await files(req, res, path);
    } catch (e) {
      if (e instanceof AdapterError) return json(res, e.status, { code: e.code, message: e.message });
      log({ at: new Date().toISOString(), path, error: e instanceof Error ? e.message : 'unknown' });
      if (!res.headersSent) json(res, e instanceof URIError ? 400 : 500, { code: 'ERROR', message: 'Something went wrong.' });
      else res.end();
    }
  });
}
