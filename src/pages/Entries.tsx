import { useDeferredValue, useMemo, useState } from 'react';
import type { Entry, Giveaway, Rules } from '../../shared/types.ts';
import { evaluate, type Row } from '../../shared/filters.ts';
import { exportName, toCsv } from '../../shared/csv.ts';
import { commentUrl } from '../../shared/links.ts';
import { RETENTION_DAYS, expiresAt } from '../../shared/retention.ts';
import { getEntries, getGiveaway, saveGiveaway } from '../store.ts';
import { download, when } from '../files.ts';
import { Avatar, Dialog, Link, Loading, Missing, Notice, Stat, StatusBadge, useAsync } from '../ui.tsx';

export function Entries({ id }: { id: string }) {
  const { data, loading, error } = useAsync(async () => ({ g: await getGiveaway(id), entries: await getEntries(id) }), [id]);
  if (loading || error) return <Loading error={error} />;
  if (!data?.g || data.g.expired) return <Missing />;
  return <Manager initial={data.g} entries={data.entries} />;
}

const list = (s: string) => s.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
const PAGE = 100;

function Manager({ initial, entries }: { initial: Giveaway; entries: Entry[] }) {
  const [g, setG] = useState(initial);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'eligible' | 'excluded' | 'all'>('eligible');
  const [order, setOrder] = useState<'collected' | 'newest' | 'oldest'>('collected');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<Row | null>(null);
  const [saveError, setSaveError] = useState('');

  const result = useMemo(() => evaluate(entries, g.rules, g.excludedIds), [entries, g.rules, g.excludedIds]);
  const update = (next: Giveaway) => { setG(next); saveGiveaway(next).then(() => setSaveError(''), e => setSaveError(e.message)); };
  const rule = (patch: Partial<Rules>) => update({ ...g, rules: { ...g.rules, ...patch } });
  const setExcluded = (chosen: string[], out: boolean) => {
    // With one entry per person a row stands for the person, or their next comment would simply take its place.
    let ids = chosen;
    if (g.rules.onePerPerson) {
      const picked = new Set(chosen);
      const people = new Set(entries.filter(e => picked.has(e.id)).map(e => e.personKey));
      ids = entries.filter(e => people.has(e.personKey)).map(e => e.id);
    }
    const next = new Set(g.excludedIds);
    ids.forEach(i => out ? next.add(i) : next.delete(i));
    update({ ...g, excludedIds: [...next] });
  };

  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const rows = useMemo(() => {
    const found = result.rows.filter(r => (view === 'all' || (view === 'eligible') === (r.reason === null)) &&
      (!query || r.entry.name.toLocaleLowerCase().includes(query) || r.entry.text.toLocaleLowerCase().includes(query)));
    if (order === 'collected') return found;
    const direction = order === 'newest' ? -1 : 1;
    return found.sort((a, b) => direction * a.entry.publishedAt.localeCompare(b.entry.publishedAt));
  }, [result, view, query, order]);
  const dated = entries.some(e => e.publishedAt);

  const toggle = (k: 'onePerPerson' | 'removeRepeats' | 'excludeOwner' | 'includeReplies', label: string) =>
    <label className="check"><input type="checkbox" checked={g.rules[k]} onChange={e => rule({ [k]: e.target.checked })} /><span>{label}</span></label>;

  return <div className="wrap page">
    <div className="split"><h1>Entries</h1><Link to={`/g/${g.id}/draw`} className="button">Choose winners</Link></div>
    <p className="source">{g.title} <StatusBadge g={g} /></p>
    {g.status !== 'complete' && g.source === 'youtube-api' && <Notice>{g.note || 'This list is not confirmed complete.'} Someone who commented may be missing from the draw.</Notice>}
    {g.source === 'import' && <Notice tone="neutral">{g.note}</Notice>}
    {g.source === 'youtube-api' && g.fetchedAt && <p className="muted">From YouTube. Removed from this browser on {when(expiresAt(g).toISOString())}, {RETENTION_DAYS} days after it was fetched.</p>}
    {saveError && <Notice tone="bad">{saveError}</Notice>}
    <div className="stats card">
      <Stat value={result.total.toLocaleString()} label="retrieved" />
      <Stat value={result.people.toLocaleString()} label="unique people" />
      <Stat value={result.duplicates.toLocaleString()} label="duplicates removed" />
      <Stat value={result.eligible.length.toLocaleString()} label="eligible entries" />
    </div>
    <div className="columns">
      <details className="card rules" open={matchMedia('(min-width: 860px)').matches}>
        <summary>Entry rules</summary>
        {toggle('onePerPerson', 'One entry per person (earliest counts)')}
        {toggle('removeRepeats', 'Ignore a person’s repeated text')}
        {entries.some(e => e.isOwner) && toggle('excludeOwner', 'Exclude the post owner')}
        {entries.some(e => e.isReply) && toggle('includeReplies', 'Count replies')}
        <ListField label="Must contain any of these words" value={g.rules.keywords} onCommit={v => rule({ keywords: v })} />
        <ListField label="Exclude comments containing" value={g.rules.excludedWords} onCommit={v => rule({ excludedWords: v })} />
        <ListField label="Excluded usernames" value={g.rules.excludedUsers} onCommit={v => rule({ excludedUsers: v })} />
        <label>Friends tagged, at least<input type="number" min={0} max={20} value={g.rules.minMentions}
          onChange={e => rule({ minMentions: Math.min(20, Math.max(0, Math.floor(Number(e.target.value)) || 0)) })} /></label>
        {dated && <>
          <label>Posted after<input type="datetime-local" value={g.rules.after} onChange={e => rule({ after: e.target.value })} /></label>
          <label>Deadline<input type="datetime-local" value={g.rules.before} onChange={e => rule({ before: e.target.value })} /></label>
        </>}
      </details>

      <section>
        <div className="toolbar">
          <input type="search" aria-label="Search names and comments" placeholder="Search names and comments" value={search}
            onChange={e => { setSearch(e.target.value); setShown(PAGE); }} />
          <select aria-label="Show" value={view} onChange={e => { setView(e.target.value as typeof view); setShown(PAGE); }}>
            <option value="eligible">Eligible</option><option value="excluded">Excluded</option><option value="all">All</option></select>
          {dated && <select aria-label="Sort" value={order} onChange={e => setOrder(e.target.value as typeof order)}>
            <option value="collected">As collected</option><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>}
        </div>
        <div className="actions">
          <span className="muted">{rows.length.toLocaleString()} shown</span>
          <button className="link" disabled={!rows.length} onClick={() => setExcluded(rows.map(r => r.entry.id), true)}>Deselect all shown</button>
          <button className="link" disabled={!g.excludedIds.length} onClick={() => update({ ...g, excludedIds: [] })}>Restore all removed</button>
          <button className="link" onClick={() => download('entries.csv', toCsv([['username', 'comment', 'date', 'profile_url', 'eligible', 'reason'],
            ...result.rows.map(r => [exportName(r.entry.name), r.entry.text, r.entry.publishedAt, r.entry.profileUrl, r.reason ? 'no' : 'yes', r.reason ?? ''])]))}>Export CSV</button>
        </div>
        {rows.length === 0 ? <p className="card">Nothing matches. Change the search or the rules.</p> :
          <ul className="entries">
            {rows.slice(0, shown).map(r => <li key={r.entry.id} className={r.reason ? 'out' : ''}>
              <input type="checkbox" aria-label={`Include ${r.entry.name}`} checked={!g.excludedIds.includes(r.entry.id)}
                onChange={e => setExcluded([r.entry.id], !e.target.checked)} />
              <Avatar url={r.entry.avatarUrl} name={r.entry.name} />
              <button className="entry" onClick={() => setOpen(r)}>
                <b>{r.entry.name}</b>{r.reason && <span className="badge neutral">{r.reason}</span>}
                <span>{r.entry.text || 'No comment text'}</span>
              </button>
            </li>)}
          </ul>}
        {rows.length > shown && <button className="button quiet" onClick={() => setShown(shown + PAGE)}>Show more</button>}
      </section>
    </div>

    {open && <Dialog title={open.entry.name} onClose={() => setOpen(null)}>
      <p className="quote">{open.entry.text || 'No comment text'}</p>
      {open.entry.publishedAt && <p className="muted">{when(open.entry.publishedAt)}</p>}
      {open.reason && <p>Not eligible: {open.reason.toLowerCase()}.</p>}
      <p className="muted">{entries.filter(e => e.personKey === open.entry.personKey).length} comment(s) from this person.</p>
      <div className="actions">
        {commentUrl(g, open.entry) && <a className="button quiet" href={commentUrl(g, open.entry)!} target="_blank" rel="noreferrer">View comment</a>}
        {open.entry.profileUrl.startsWith('https://') && <a className="button quiet" href={open.entry.profileUrl} target="_blank" rel="noreferrer">Open profile</a>}
        <button className="button quiet" onClick={() => { setExcluded([open.entry.id], !g.excludedIds.includes(open.entry.id)); setOpen(null); }}>
          {g.excludedIds.includes(open.entry.id) ? 'Restore entry' : 'Remove entry'}</button>
        <button className="button danger" onClick={() => { rule({ excludedUsers: [...g.rules.excludedUsers, open.entry.name] }); setOpen(null); }}>Exclude user</button>
      </div>
    </Dialog>}
  </div>;
}

/** Commits on blur, so typing commas and spaces is not interrupted. */
function ListField({ label, value, onCommit }: { label: string; value: string[]; onCommit: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setText(value.join(', ')); }
  return <label>{label}<input value={text} placeholder="Separate with commas" onChange={e => setText(e.target.value)}
    onBlur={() => onCommit(list(text))} onKeyDown={e => { if (e.key === 'Enter') onCommit(list(text)); }} /></label>;
}
