import { useEffect, useRef, useState } from 'react';
import type { DrawRecord, Giveaway, Pick } from '../../shared/types.ts';
import { platformInfo } from '../../shared/platforms.ts';
import { promoteBackup } from '../../shared/draw.ts';
import { exportName, toCsv } from '../../shared/csv.ts';
import { commentUrl } from '../../shared/links.ts';
import { getDraw, getGiveaway, getPool, saveDraw } from '../store.ts';
import { announcement, announcementImage, byRole, download, resultsCsv, stamp, when } from '../files.ts';
import { confetti } from '../confetti.ts';
import { Avatar, Dialog, Link, Loading, Missing, Notice, useAsync } from '../ui.tsx';

export function Reveal({ id, drawId }: { id: string; drawId: string }) {
  const { data, loading, error, reload } = useAsync(async () => ({ g: await getGiveaway(id), d: await getDraw(drawId) }), [id, drawId]);
  if (loading || error) return <Loading error={error} />;
  if (!data?.g || !data.d || data.d.giveawayId !== id) return <Missing />;
  return <Stage g={data.g} d={data.d} reload={reload} />;
}

const seenKey = (id: string) => `revealed:${id}`;

function Stage({ g, d, reload }: { g: Giveaway; d: DrawRecord; reload: () => void }) {
  const winners = byRole(d, 'winner'), backups = byRole(d, 'backup'), removed = byRole(d, 'removed');
  const [revealed, setRevealed] = useState(() => { try { return Number(sessionStorage.getItem(seenKey(d.id))) || 0; } catch { return 0; } });
  const [message, setMessage] = useState('');
  const [replacing, setReplacing] = useState<Pick | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLLIElement>(null);
  const all = revealed >= winners.length;
  const view = (p: Pick) => {
    const href = commentUrl(g, p.entry);
    return href && <a href={href} target="_blank" rel="noreferrer" aria-label={`View comment by ${p.entry.name}`}>View comment</a>;
  };

  const show = (count: number) => {
    setRevealed(count);
    try { sessionStorage.setItem(seenKey(d.id), String(count)); } catch { /* optional */ }
    confetti();
  };
  useEffect(() => { if (revealed) last.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [revealed]);

  const copy = async (text: string, done: string) => {
    try { await navigator.clipboard.writeText(text); setMessage(done); } catch { setMessage('Copying is blocked in this browser.'); }
  };
  const image = async (share: boolean) => {
    try {
      const file = new File([await announcementImage(g, d)], `winners-${stamp(d.createdAt)}.png`, { type: 'image/png' });
      if (share && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: announcement(g, d) });
      else download(file.name, file);
    } catch (e) { if ((e as Error).name !== 'AbortError') setMessage((e as Error).message); }
  };

  return <div className="stage" ref={stage}>
    <div className="wrap page">
      <header className="stage-head">
        <h1>{all ? (winners.length === 1 ? 'The winner' : 'The winners') : 'Ready to reveal'}</h1>
        <p>{platformInfo(g.platform).name} giveaway, draw {d.number}. {d.poolSize.toLocaleString()} eligible entries from {d.peopleCount.toLocaleString()} people.</p>
      </header>
      {g.expired && <Notice tone="neutral">Names and comments from this YouTube draw were removed after 30 days. The date, counts and fingerprint remain.</Notice>}
      {!g.expired && !all && <div className="actions center">
        <button className="button big" onClick={() => show(revealed + 1)}>Reveal winner {revealed + 1} of {winners.length}</button>
        {winners.length > 1 && <button className="button quiet" onClick={() => show(winners.length)}>Reveal all</button>}
      </div>}

      {!g.expired && <ol className={`tickets ${winners.length === 1 ? 'single' : ''}`} aria-live="polite">
        {winners.slice(0, revealed).map((p, i) => <li key={p.entry.id} className="ticket" ref={i === revealed - 1 ? last : undefined}>
          <div className="stub"><b>{p.rank}</b></div>
          <div className="ticket-body">
            <div className="who"><Avatar url={p.entry.avatarUrl} name={p.entry.name} />
              <div><h2>{p.entry.name}</h2><span className="muted">{platformInfo(g.platform).name}</span></div></div>
            {p.entry.text && <p className="quote">{p.entry.text}</p>}
            <div className="actions">
              {view(p)}
              <button className="link" onClick={() => copy([p.entry.name, p.entry.text, p.entry.profileUrl].filter(Boolean).join('\n'), `Copied ${p.entry.name}`)}>Copy</button>
              {p.entry.profileUrl.startsWith('https://') && <a href={p.entry.profileUrl} target="_blank" rel="noreferrer">Profile</a>}
              {backups.length > 0 && <button className="link" onClick={() => setReplacing(p)}>Replace</button>}
            </div>
          </div>
        </li>)}
      </ol>}

      {all && !g.expired && <>
        <div className="actions center">
          <button className="button" onClick={() => copy(announcement(g, d), 'Announcement copied')}>Copy announcement</button>
          <button className="button quiet" onClick={() => copy(winners.map(p => p.entry.name).join('\n'), 'Winner list copied')}>Copy names</button>
          <button className="button quiet" onClick={() => image(false)}>Download image</button>
          {typeof navigator.share === 'function' && <button className="button quiet" onClick={() => image(true)}>Share</button>}
        </div>
        {(backups.length > 0 || removed.length > 0) && <details className="card">
          <summary>Backup winners ({backups.length}){removed.length > 0 && ` and replaced (${removed.length})`}</summary>
          {backups.length > 0 && <ol>{backups.map(p => <li key={p.entry.id}>{p.entry.name} {view(p)}</li>)}</ol>}
          {removed.map(p => <p key={p.entry.id} className="muted">{p.entry.name} was replaced for place {p.rank}. {view(p)}</p>)}
        </details>}
      </>}
      <p role="status" className="center muted">{message}</p>

      <section className="record">
        <h2>Draw record</h2>
        <dl>
          <dt>Drawn</dt><dd>{when(d.createdAt)}</dd>
          <dt>Source</dt><dd>{g.url ? <a href={g.url} target="_blank" rel="noreferrer">{g.url}</a> : 'Imported list'}</dd>
          <dt>Method</dt><dd>Secure random, without replacement{d.settings.onePrizePerPerson ? ', one prize per person' : ''}</dd>
          {d.poolHash && <><dt>Entry list fingerprint (SHA-256)</dt><dd className="serial">{d.poolHash}</dd></>}
        </dl>
        {(all || g.expired) && <div className="actions">
          <button className="button quiet" onClick={() => download(`results-${stamp(d.createdAt)}.csv`, resultsCsv(g, [d]))}>Export results</button>
          {!g.expired && <button className="button quiet" onClick={async () => download(`entry-pool-${stamp(d.createdAt)}.csv`,
            toCsv([['id', 'username', 'comment', 'date'], ...(await getPool(d.id)).map(e => [e.id, exportName(e.name), e.text, e.publishedAt])]))}>Export entry list</button>}
          {document.fullscreenEnabled && <button className="button quiet" onClick={() => document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen()}>Full screen</button>}
          <Link to="/history" className="button quiet">History</Link>
        </div>}
      </section>
    </div>

    {replacing && <Dialog title={`Replace ${replacing.entry.name}?`} onClose={() => setReplacing(null)}>
      <p>The first backup, {backups[0]?.entry.name}, takes place {replacing.rank}. The change is kept in the draw record and exports.</p>
      <button className="button" onClick={async () => { await saveDraw({ ...d, picks: promoteBackup(d.picks, replacing.rank) }); setReplacing(null); reload(); }}>Use backup</button>
    </Dialog>}
  </div>;
}
