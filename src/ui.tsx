import { useEffect, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { navigate, useLocation } from './router.ts';
import type { CollectionStatus, Giveaway } from '../shared/types.ts';

export function Link({ to, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return <a href={to} {...rest} onClick={e => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); navigate(to);
  }}>{children}</a>;
}

const NAV = [['/dashboard', 'Dashboard'], ['/history', 'History'], ['/settings', 'Settings']] as const;

export function Shell({ children }: { children: ReactNode }) {
  const { path } = useLocation();
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="top">
      <div className="wrap">
        <Link to="/" className="brand"><img src="/icon.svg" alt="" width="28" height="28" />Community Picker</Link>
        <nav aria-label="Main">
          {NAV.map(([to, label]) => <Link key={to} to={to} aria-current={path === to ? 'page' : undefined}>{label}</Link>)}
        </nav>
        <Link to="/new" className="button small">New giveaway</Link>
      </div>
    </header>
    <main id="main">{children}</main>
    <footer>
      <div className="wrap">
        <p>Community Picker is an independent tool. It is not endorsed by YouTube, Instagram, TikTok or Facebook.</p>
        <p><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></p>
      </div>
    </footer>
  </>;
}

const STATUS: Record<CollectionStatus, [string, string]> = {
  complete: ['good', 'Matches platform total'], partial: ['warn', 'Possibly incomplete'],
  unverified: ['neutral', 'Completeness unverified'], collecting: ['warn', 'Unfinished']
};
export function StatusBadge({ g }: { g: Giveaway }) {
  const [tone, label] = g.expired ? ['neutral', 'Data expired'] : g.source === 'import' ? ['neutral', 'Imported list'] : STATUS[g.status];
  return <span className={`badge ${tone}`}>{label}</span>;
}

export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return <div className="stat"><b>{value}</b><span>{label}</span></div>;
}

export function Notice({ tone = 'warn', children }: { tone?: 'warn' | 'bad' | 'neutral'; children: ReactNode }) {
  return <div className={`notice ${tone}`} role={tone === 'bad' ? 'alert' : undefined}>{children}</div>;
}

export function Avatar({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return url && !failed
    ? <img className="avatar" src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span className="avatar" aria-hidden="true">{[...name.replace(/^@/, '')][0]?.toUpperCase() ?? '?'}</span>;
}

/** Native dialog: focus trapping and Escape come with it. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onClose={onClose} onClick={e => { if (e.target === ref.current) onClose(); }} aria-label={title}>
    <div className="dialog-body">
      <div className="split"><h2>{title}</h2><button className="button quiet small" onClick={onClose}>Close</button></div>
      {children}
    </div>
  </dialog>;
}

export function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(data => live && set({ data, loading: false }), e => live && set({ error: e.message, loading: false }));
    return () => { live = false; };
  }, [...deps, version]);
  return { ...state, reload: () => setVersion(v => v + 1) };
}

export function Loading({ error }: { error?: string }) {
  return <div className="wrap page">{error ? <Notice tone="bad">{error}</Notice> : <p className="muted">Loading</p>}</div>;
}
export function Missing() {
  return <div className="wrap page narrow"><h1>Not found</h1>
    <p>This giveaway is not saved in this browser. It may have been deleted, or created on another device.</p>
    <Link to="/new" className="button">Start a giveaway</Link></div>;
}
