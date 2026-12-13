import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import './styles.css';
import { useLocation } from './router.ts';
import { applyTheme, loadSettings } from './settings.ts';
import { purgeExpired } from './store.ts';
import { Link, Shell } from './ui.tsx';
import { Landing } from './pages/Landing.tsx';
import { NewGiveaway, Privacy, SettingsPage, Terms } from './pages/Simple.tsx';
import { Collect } from './pages/Collect.tsx';
import { Entries } from './pages/Entries.tsx';
import { DrawPage } from './pages/Draw.tsx';
import { Reveal } from './pages/Reveal.tsx';
import { Dashboard, History } from './pages/Library.tsx';

applyTheme(loadSettings().theme);

function Route() {
  const { path } = useLocation();
  const [, section, id, page, sub] = path.split('/');
  if (section === 'g' && id) {
    if (page === 'collect') return <Collect key={id} id={id} />;
    if (page === 'entries') return <Entries key={id} id={id} />;
    if (page === 'draw') return sub ? <Reveal key={sub} id={id} drawId={sub} /> : <DrawPage key={id} id={id} />;
  }
  const pages: Record<string, () => React.ReactNode> = {
    '/': Landing, '/new': NewGiveaway, '/dashboard': Dashboard, '/history': History, '/settings': SettingsPage, '/privacy': Privacy, '/terms': Terms
  };
  const Page = pages[path];
  return Page ? <Page /> : <div className="wrap page"><h1>Page not found</h1><Link to="/" className="button">Go home</Link></div>;
}

function App() {
  // Expired data is removed before any page can read it.
  const [ready, setReady] = useState(false);
  useEffect(() => { purgeExpired().catch(() => {}).finally(() => setReady(true)); }, []);
  return <Shell>{ready && <Route />}</Shell>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
