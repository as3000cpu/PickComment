import { useEffect, useState } from 'react';
import { PLATFORMS, parseContentUrl, platformInfo } from '../shared/platforms.ts';
import { defaultRules } from '../shared/filters.ts';
import { importEntries, MAX_IMPORT_BYTES } from '../shared/csv.ts';
import type { Giveaway, Platform } from '../shared/types.ts';
import { saveEntries, saveGiveaway } from './store.ts';
import { navigate } from './router.ts';
import { Notice } from './ui.tsx';

export interface ServerStatus { youtube: boolean; youtubePosts: boolean }
export function useServerStatus() {
  const [status, set] = useState<ServerStatus | null>(null);
  useEffect(() => {
    fetch('/api/status').then(r => r.ok ? r.json() : Promise.reject()).then(set, () => set({ youtube: false, youtubePosts: false }));
  }, []);
  return status;
}

function blank(platform: Platform, source: Giveaway['source'], url: string): Giveaway {
  return { id: crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2), title: `${platformInfo(platform).name} giveaway`,
    platform, source, url, channelTitle: '', createdAt: new Date().toISOString(), fetchedAt: '', status: 'collecting', note: '',
    reportedCount: null, withReplies: false, cursor: null, entryCount: 0, peopleCount: 0, rules: defaultRules(), excludedIds: [], expired: false };
}

/** The link box and, when a link cannot be fetched, the file import that replaces it. */
export function Start({ initialUrl = '', initialPlatform = 'youtube', full = false }: { initialUrl?: string; initialPlatform?: Platform; full?: boolean }) {
  const [url, setUrl] = useState(initialUrl);
  const [platform, setPlatform] = useState<Platform>(initialPlatform);
  const [withReplies, setWithReplies] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const server = useServerStatus();

  const ref = parseContentUrl(url);
  const active = ref?.platform ?? platform;
  const info = platformInfo(active);
  const blockedReason = !server || info.method !== 'api' ? '' :
    !server.youtube ? 'This site has no YouTube API key yet, so comments cannot be fetched.' :
    ref?.kind === 'post' && !server.youtubePosts ? 'YouTube only gives Community post comments to projects approved for its pilot. This site is not one.' : '';
  const canFetch = info.method === 'api' && !blockedReason;
  const showImport = !canFetch || importing;

  async function fetchComments(e: React.FormEvent) {
    e.preventDefault();
    if (!canFetch) return;
    if (!ref) return setError('Paste a full link, for example https://www.youtube.com/watch?v=…');
    if (!full) return navigate('/new?url=' + encodeURIComponent(ref.url));
    setBusy(true);
    try {
      const g = { ...blank('youtube', 'youtube-api', ref.url), withReplies };
      g.rules = { ...g.rules, includeReplies: withReplies };
      await saveGiveaway(g);
      navigate(`/g/${g.id}/collect`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  async function importText(content: string, fileName: string) {
    setError('');
    setBusy(true);
    try {
      if (url.trim() && !ref) throw new Error('The link is not recognised. Fix it or clear it.');
      const result = importEntries(content, fileName);
      if (!result.entries.length) throw new Error('No usernames were found in that list.');
      const g: Giveaway = { ...blank(active, 'import', ref?.url ?? ''), status: 'unverified', fetchedAt: new Date().toISOString(),
        entryCount: result.entries.length, peopleCount: new Set(result.entries.map(x => x.personKey)).size,
        note: `Imported ${result.entries.length} rows from ${fileName || 'pasted text'}.` +
          (result.skipped ? ` ${result.skipped} rows without a name or with a repeated ID were skipped.` : '') +
          (result.truncated ? ' The file was longer than the limit, so the rest was left out.' : '') };
      await saveEntries(g.id, result.entries, 0);
      await saveGiveaway(g);
      navigate(`/g/${g.id}/entries`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  async function chosen(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) return setError('That file is larger than 5 MB.');
    await importText(await file.text(), file.name);
  }

  return <div className="start">
    <fieldset className="platforms">
      <legend className="sr">Platform</legend>
      {PLATFORMS.map(p => <label key={p.id} className={active === p.id ? 'on' : ''}>
        <input type="radio" name="platform" checked={active === p.id} onChange={() => { setPlatform(p.id); if (ref && ref.platform !== p.id) setUrl(''); setError(''); }} />
        {p.name}
      </label>)}
    </fieldset>
    <form onSubmit={fetchComments} className="urlbar" noValidate>
      <label className="sr" htmlFor="url">Post or video link</label>
      <input id="url" type="url" inputMode="url" autoComplete="off" value={url} placeholder={`Paste a ${info.name} link`}
        onChange={e => { setUrl(e.target.value); setError(''); }} />
      {info.method === 'api' && (full || !blockedReason) && <button className="button" disabled={busy || !!blockedReason}>Get comments</button>}
      {!full && !canFetch && <button type="button" className="button" onClick={() => navigate(`/new?platform=${active}&url=${encodeURIComponent(url)}`)}>Import entries</button>}
    </form>
    {!full && blockedReason && <Notice>{blockedReason}</Notice>}
    <p className="support">{info.formats}. {info.explanation}</p>
    {error && <Notice tone="bad">{error}</Notice>}
    {full && <>
      {blockedReason && <Notice>{blockedReason} Import a list below instead.</Notice>}
      {canFetch && <label className="check"><input type="checkbox" checked={withReplies} onChange={e => setWithReplies(e.target.checked)} />
        <span>Also collect replies and count them as entries. Uses more of the daily limit.</span></label>}
      {canFetch && !importing && <button className="link" onClick={() => setImporting(true)}>Import a file instead</button>}
      {showImport && <section className="card import">
        <h2>Import entries</h2>
        <p>A CSV with a <code>username</code> or <code>name</code> column (<code>comment</code> and <code>date</code> are optional), or a text file with one entry per line. The file stays on your device.</p>
        <label className="button quiet file">Choose a CSV or TXT file
          <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" disabled={busy} onChange={e => { chosen(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <label htmlFor="paste">Or type or paste a list</label>
        <textarea id="paste" rows={5} value={pasted} onChange={e => setPasted(e.target.value)} placeholder={'One per line: username\nor username: comment'} />
        <button className="button" disabled={busy || !pasted.trim()} onClick={() => importText(pasted, '')}>Import list</button>
      </section>}
    </>}
  </div>;
}
