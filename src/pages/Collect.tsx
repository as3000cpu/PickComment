import { useEffect, useRef, useState } from 'react';
import type { Giveaway } from '../../shared/types.ts';
import { collect, type ApiError, type Progress } from '../collector.ts';
import { getGiveaway, saveGiveaway } from '../store.ts';
import { Link, Loading, Missing, Notice, Stat, StatusBadge, useAsync } from '../ui.tsx';

export function Collect({ id }: { id: string }) {
  const { data, loading, error } = useAsync(() => getGiveaway(id), [id]);
  if (loading || error) return <Loading error={error} />;
  if (!data || data.source !== 'youtube-api' || data.expired) return <Missing />;
  return <Runner start={data} />;
}

function Runner({ start }: { start: Giveaway }) {
  const [g, setG] = useState(start);
  const [progress, setProgress] = useState<Progress>({ entries: start.entryCount, reported: start.reportedCount, message: 'Starting' });
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<{ code: string; message: string } | null>(null);
  const controller = useRef<AbortController | null>(null);

  async function run(from: Giveaway) {
    controller.current?.abort();
    const mine = controller.current = new AbortController();
    setRunning(true); setFailure(null);
    try {
      const done = await collect(from, mine.signal, p => { if (!mine.signal.aborted) setProgress(p); });
      if (!mine.signal.aborted) setG(done);
    } catch (e) {
      if (!mine.signal.aborted) setFailure({ code: (e as ApiError).code ?? 'ERROR', message: (e as Error).message });
    }
    const latest = await getGiveaway(from.id);
    if (controller.current === mine) { setRunning(false); if (latest) setG(latest); }
  }

  useEffect(() => {
    if (start.status === 'collecting') run(start);
    return () => controller.current?.abort();
  }, []);

  async function stop() {
    controller.current?.abort();
    controller.current = null;
    setRunning(false);
    const latest = (await getGiveaway(g.id)) ?? g;
    const stopped: Giveaway = { ...latest, status: 'partial', note: 'Collection was stopped before the end. This list is incomplete.' };
    await saveGiveaway(stopped);
    setG(stopped);
  }

  const done = !running && g.status !== 'collecting' && !g.cursor;
  const count = running ? progress.entries : g.entryCount;
  const reported = running ? progress.reported : g.reportedCount;
  const share = done ? 1 : reported ? Math.min(0.99, count / reported) : undefined;

  return <div className="wrap page narrow">
    <h1>{done ? 'Comments collected' : 'Collecting comments'}</h1>
    <p className="source">{g.title}{g.channelTitle && ` by ${g.channelTitle}`}<br /><a href={g.url} target="_blank" rel="noreferrer">{g.url}</a> on YouTube</p>
    <section className="card">
      <div className="stats"><Stat value={count.toLocaleString()} label="entries retrieved" />
        {reported !== null && <Stat value={reported.toLocaleString()} label="comments YouTube reports" />}
        {done && <Stat value={g.peopleCount.toLocaleString()} label="unique people" />}</div>
      <progress value={share} max={1} aria-label="Collection progress" />
      <p role="status">{running ? progress.message : done ? <><StatusBadge g={g} /> {g.note}</> : g.note || 'Paused'}</p>
      {failure && <Notice tone="bad">{failure.message}{count > 0 && ' What was collected is saved, but the list is incomplete.'}</Notice>}
      <div className="actions">
        {running && <button className="button quiet" onClick={stop}>Stop</button>}
        {!running && !done && !['UNSUPPORTED', 'COMMENTS_DISABLED', 'NOT_FOUND', 'POST_ACCESS'].includes(failure?.code ?? '') &&
          <button className="button" onClick={() => run(g)}>Continue collecting</button>}
        {!running && count > 0 && <Link to={`/g/${g.id}/entries`} className={done ? 'button' : 'button quiet'}>Review entries</Link>}
        {!running && count === 0 && <Link to={`/new?url=${encodeURIComponent(g.url)}`} className="button quiet">Back</Link>}
      </div>
    </section>
  </div>;
}
