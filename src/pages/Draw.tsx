import { useMemo, useRef, useState } from 'react';
import type { DrawRecord, Entry, Giveaway } from '../../shared/types.ts';
import { evaluate } from '../../shared/filters.ts';
import { draw, poolHash, MAX_BACKUPS, MAX_WINNERS } from '../../shared/draw.ts';
import { getEntries, getGiveaway, listDraws, saveDraw } from '../store.ts';
import { navigate } from '../router.ts';
import { loadSettings } from '../settings.ts';
import { when } from '../files.ts';
import { Dialog, Link, Loading, Missing, Notice, Stat, useAsync } from '../ui.tsx';

export function DrawPage({ id }: { id: string }) {
  const { data, loading, error } = useAsync(async () => ({ g: await getGiveaway(id), entries: await getEntries(id), draws: await listDraws(id) }), [id]);
  if (loading || error) return <Loading error={error} />;
  if (!data?.g || data.g.expired) return <Missing />;
  return <Setup g={data.g} entries={data.entries} draws={data.draws} />;
}

function Setup({ g, entries, draws }: { g: Giveaway; entries: Entry[]; draws: DrawRecord[] }) {
  const defaults = loadSettings();
  const [winners, setWinners] = useState(String(defaults.winners));
  const [backups, setBackups] = useState(String(defaults.backups));
  const [onePrize, setOnePrize] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const result = useMemo(() => evaluate(entries, g.rules, g.excludedIds), [g, entries]);
  const places = onePrize ? result.eligiblePeople : result.eligible.length;
  const w = Number(winners), b = Number(backups);
  const problem = !Number.isInteger(w) || w < 1 || w > MAX_WINNERS ? `Choose 1 to ${MAX_WINNERS} winners.`
    : !Number.isInteger(b) || b < 0 || b > MAX_BACKUPS ? `Choose 0 to ${MAX_BACKUPS} backups.`
    : w > places ? `Only ${places} can win with these rules.` : '';
  const rules = [
    g.rules.onePerPerson ? 'One entry per person' : 'Every comment is an entry',
    g.rules.keywords.length && `Contains: ${g.rules.keywords.join(' or ')}`,
    g.rules.minMentions && `Tags at least ${g.rules.minMentions}`,
    g.rules.excludedWords.length && `Without: ${g.rules.excludedWords.join(', ')}`,
    g.rules.excludedUsers.length && `${g.rules.excludedUsers.length} usernames excluded`,
    g.excludedIds.length && `${g.excludedIds.length} entries removed by hand`,
    g.rules.before && `Deadline ${when(new Date(g.rules.before).toISOString())}`
  ].filter(Boolean) as string[];

  async function run() {
    if (busy.current) return; // A double tap must not create two draws.
    busy.current = true;
    try {
      const settings = { winners: w, backups: b, onePrizePerPerson: onePrize };
      const record: DrawRecord = {
        id: crypto.randomUUID?.() ?? Date.now().toString(36), giveawayId: g.id, number: draws.length + 1, createdAt: new Date().toISOString(),
        rules: g.rules, excludedIds: g.excludedIds, settings, poolSize: result.eligible.length, peopleCount: result.eligiblePeople,
        poolHash: await poolHash(result.eligible), collectionStatus: g.status, picks: draw(result.eligible, settings)
      };
      await saveDraw(record, result.eligible); // Saved before the reveal, so a result cannot be quietly discarded.
      navigate(`/g/${g.id}/draw/${record.id}`);
    } catch (e) { setError((e as Error).message); busy.current = false; }
  }

  return <div className="wrap page narrow">
    <h1>Choose winners</h1>
    <p><Link to={`/g/${g.id}/entries`}>Back to entries</Link></p>
    {g.status !== 'complete' && g.source === 'youtube-api' && <Notice>This comment list is not confirmed complete.</Notice>}
    <section className="card">
      <div className="stats"><Stat value={result.eligible.length.toLocaleString()} label="eligible entries" />
        <Stat value={result.eligiblePeople.toLocaleString()} label="people" /></div>
      <ul className="rule-list">{rules.map(r => <li key={r}>{r}</li>)}</ul>
      <div className="fields">
        <label>Winners<input type="number" inputMode="numeric" min={1} max={MAX_WINNERS} value={winners} onChange={e => setWinners(e.target.value)} /></label>
        <label>Backup winners<input type="number" inputMode="numeric" min={0} max={MAX_BACKUPS} value={backups} onChange={e => setBackups(e.target.value)} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={onePrize} onChange={e => setOnePrize(e.target.checked)} /><span>A person can only win once</span></label>
      {problem && <Notice>{problem}</Notice>}
      {!problem && w + b > places && <Notice tone="neutral">Only {places - w} backups can be drawn.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}
      <button className="button big" disabled={!!problem} onClick={() => draws.length ? setConfirming(true) : run()}>Draw winners</button>
    </section>
    {draws.length > 0 && <section className="card">
      <h2>Earlier draws</h2>
      <ul>{draws.map(d => <li key={d.id}><Link to={`/g/${g.id}/draw/${d.id}`}>Draw {d.number}, {when(d.createdAt)}</Link></li>)}</ul>
    </section>}
    {confirming && <Dialog title="Draw again?" onClose={() => setConfirming(false)}>
      <p>This giveaway already has {draws.length} draw{draws.length > 1 ? 's' : ''}. The new one is saved as draw {draws.length + 1}, and earlier results stay in the record.</p>
      <p>To replace one winner who does not qualify, open the draw and use a backup instead.</p>
      <button className="button" onClick={() => { setConfirming(false); run(); }}>Draw again</button>
    </Dialog>}
  </div>;
}
