import { useState } from 'react';
import type { DrawRecord, Giveaway, Platform } from '../../shared/types.ts';
import { PLATFORMS, platformInfo } from '../../shared/platforms.ts';
import { deleteGiveaway, listDraws, listGiveaways } from '../store.ts';
import { byRole, download, resultsCsv, when } from '../files.ts';
import { Dialog, Link, Loading, Stat, StatusBadge, useAsync } from '../ui.tsx';

const load = async () => ({ giveaways: await listGiveaways(), draws: await listDraws() });
const latest = (draws: DrawRecord[], g: Giveaway) => draws.find(d => d.giveawayId === g.id);
const next = (g: Giveaway, d?: DrawRecord) => d ? `/g/${g.id}/draw/${d.id}` : g.status === 'collecting' || g.cursor ? `/g/${g.id}/collect` : `/g/${g.id}/entries`;

function Item({ g, d, children }: { g: Giveaway; d?: DrawRecord; children?: React.ReactNode }) {
  const names = d ? byRole(d, 'winner').map(p => p.entry.name).filter(Boolean) : [];
  return <li className="card item">
    <div className="split">
      <h3>{g.expired && !d ? <span>{g.title}</span> : <Link to={next(g, d)}>{g.title}</Link>}</h3>
      <StatusBadge g={g} />
    </div>
    <p className="muted">{platformInfo(g.platform).name}, {when(g.createdAt)}. {(d?.poolSize ?? g.entryCount).toLocaleString()} {d ? 'eligible entries' : 'entries'}.</p>
    {g.url && <p className="url"><a href={g.url} target="_blank" rel="noreferrer">{g.url}</a></p>}
    <p>{d ? names.length ? `Winners: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}` : `${byRole(d, 'winner').length} winners drawn` : 'No draw yet'}</p>
    {children}
  </li>;
}

export function Dashboard() {
  const { data, loading, error } = useAsync(load, []);
  if (loading || error) return <Loading error={error} />;
  const { giveaways, draws } = data!;
  const newest = giveaways.map(g => latest(draws, g)).filter(Boolean) as DrawRecord[];
  return <div className="wrap page">
    <div className="split"><h1>Dashboard</h1><Link to="/new" className="button">New giveaway</Link></div>
    <div className="stats card">
      <Stat value={giveaways.length} label="giveaways" />
      <Stat value={giveaways.reduce((n, g) => n + g.peopleCount, 0).toLocaleString()} label="participants" />
      <Stat value={newest.reduce((n, d) => n + byRole(d, 'winner').length, 0).toLocaleString()} label="winners" />
    </div>
    <h2>Recent giveaways</h2>
    {giveaways.length === 0 ? <div className="card"><p>No giveaways yet. Paste a video link or import a list to run your first draw.</p><Link to="/new" className="button">Start a giveaway</Link></div>
      : <><ul className="grid">{giveaways.slice(0, 6).map(g => <Item key={g.id} g={g} d={latest(draws, g)} />)}</ul>
        {giveaways.length > 6 && <p><Link to="/history">See all {giveaways.length}</Link></p>}</>}
  </div>;
}

export function History() {
  const { data, loading, error, reload } = useAsync(load, []);
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState<Platform | ''>('');
  const [deleting, setDeleting] = useState<Giveaway | null>(null);
  if (loading || error) return <Loading error={error} />;
  const { giveaways, draws } = data!;
  const q = search.trim().toLocaleLowerCase();
  const found = giveaways.filter(g => (!platform || g.platform === platform) && (!q ||
    [g.title, g.url, ...draws.filter(d => d.giveawayId === g.id).flatMap(d => d.picks.map(p => p.entry.name))].some(v => v.toLocaleLowerCase().includes(q))));
  return <div className="wrap page">
    <h1>History</h1>
    <div className="toolbar">
      <input type="search" aria-label="Search history" placeholder="Search by title, link or winner" value={search} onChange={e => setSearch(e.target.value)} />
      <select aria-label="Platform" value={platform} onChange={e => setPlatform(e.target.value as Platform | '')}>
        <option value="">All platforms</option>{PLATFORMS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
    </div>
    {found.length === 0 && <p className="card">{giveaways.length ? 'Nothing matches that search.' : 'Finished giveaways will be listed here.'}</p>}
    <ul className="grid">{found.map(g => {
      const mine = draws.filter(d => d.giveawayId === g.id);
      return <Item key={g.id} g={g} d={mine[0]}>
        <div className="actions">
          {mine.length > 0 && <button className="link" onClick={() => download('giveaway-results.csv', resultsCsv(g, mine))}>Export results</button>}
          {!g.expired && g.entryCount > 0 && <Link to={`/g/${g.id}/entries`}>Entries</Link>}
          {mine.length > 1 && <span className="muted">{mine.length} draws</span>}
          <button className="link danger" onClick={() => setDeleting(g)}>Delete</button>
        </div>
      </Item>;
    })}</ul>
    {deleting && <Dialog title="Delete this giveaway?" onClose={() => setDeleting(null)}>
      <p>{deleting.title}: its entries and draw results will be removed from this browser.</p>
      <button className="button danger" onClick={async () => { await deleteGiveaway(deleting.id); setDeleting(null); reload(); }}>Delete</button>
    </Dialog>}
  </div>;
}
