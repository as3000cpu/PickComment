import { useState } from 'react';
import type { Platform } from '../../shared/types.ts';
import { PLATFORMS } from '../../shared/platforms.ts';
import { RETENTION_DAYS } from '../../shared/retention.ts';
import { Start } from '../start.tsx';
import { useLocation, navigate } from '../router.ts';
import { deleteEverything, listDraws, listGiveaways, getEntries } from '../store.ts';
import { download } from '../files.ts';
import { loadSettings, saveSettings, type Settings } from '../settings.ts';
import { Dialog } from '../ui.tsx';

export function NewGiveaway() {
  const { query } = useLocation();
  const platform = PLATFORMS.find(p => p.id === query.get('platform'))?.id as Platform | undefined;
  return <div className="wrap page narrow">
    <h1>New giveaway</h1>
    <Start key={query.toString()} full initialUrl={query.get('url') ?? ''} initialPlatform={platform} />
  </div>;
}

export function SettingsPage() {
  const [s, set] = useState(loadSettings);
  const [confirming, setConfirming] = useState(false);
  const update = (patch: Partial<Settings>) => { const next = { ...s, ...patch }; set(next); saveSettings(next); };
  const number = (v: string, min: number) => Math.min(100, Math.max(min, Math.floor(Number(v)) || min));
  async function backup() {
    const giveaways = await listGiveaways();
    const data = { exportedAt: new Date().toISOString(), draws: await listDraws(),
      giveaways: await Promise.all(giveaways.map(async g => ({ ...g, entries: await getEntries(g.id) }))) };
    download('community-picker-data.json', JSON.stringify(data, null, 2), 'application/json');
  }
  return <div className="wrap page narrow">
    <h1>Settings</h1>
    <section className="card">
      <h2>Appearance</h2>
      <label>Theme<select value={s.theme} onChange={e => update({ theme: e.target.value as Settings['theme'] })}>
        <option value="light">Light</option><option value="dark">Dark</option><option value="system">Match device</option></select></label>
    </section>
    <section className="card">
      <h2>Draw defaults</h2>
      <div className="fields">
        <label>Winners<input type="number" min={1} max={100} value={s.winners} onChange={e => update({ winners: number(e.target.value, 1) })} /></label>
        <label>Backups<input type="number" min={0} max={100} value={s.backups} onChange={e => update({ backups: number(e.target.value, 0) })} /></label>
      </div>
    </section>
    <section className="card">
      <h2>Your data</h2>
      <p>Giveaways are stored only in this browser. There are no accounts yet, so nothing syncs between devices. Names and comments fetched from YouTube are removed after {RETENTION_DAYS} days.</p>
      <div className="actions"><button className="button quiet" onClick={backup}>Download all data</button>
        <button className="button danger" onClick={() => setConfirming(true)}>Delete all data</button></div>
    </section>
    {confirming && <Dialog title="Delete all data?" onClose={() => setConfirming(false)}>
      <p>Every giveaway, entry and draw result in this browser will be removed. This cannot be undone.</p>
      <button className="button danger" onClick={async () => { await deleteEverything(); navigate('/dashboard'); }}>Delete everything</button>
    </Dialog>}
  </div>;
}

const contact = import.meta.env.VITE_CONTACT_EMAIL as string | undefined;
const Contact = () => <p>{contact ? <>Contact: <a href={`mailto:${contact}`}>{contact}</a></> : 'The operator of this site has not published a contact address yet.'}</p>;

export function Privacy() {
  return <div className="wrap page narrow prose">
    <h1>Privacy</h1>
    <h2>What stays on your device</h2>
    <p>Imported files, fetched comments (names, profile links, pictures’ addresses and text), rules and draw results are stored in your browser. There are no accounts, analytics or advertising cookies.</p>
    <h2>What our server handles</h2>
    <p>When you fetch YouTube comments, the link and page position pass through our server to the YouTube API, and the response passes back. The server does not save comments or names. It keeps a technical log of request path, status and duration, and holds IP addresses in memory to limit abuse.</p>
    <h2>YouTube</h2>
    <p>This site uses YouTube API Services. See the <a href="https://policies.google.com/privacy">Google Privacy Policy</a> and the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>. YouTube data saved in your browser is deleted {RETENTION_DAYS} days after it was fetched. Profile pictures load directly from Google’s servers.</p>
    <h2>Deleting data</h2>
    <p>Delete one giveaway from History, or everything from Settings. If you commented on a post and want your entry removed, ask the organizer who ran the draw; their copy is on their device, not ours.</p>
    <Contact />
  </div>;
}

export function Terms() {
  return <div className="wrap page narrow prose">
    <h1>Terms</h1>
    <p>By using this site to fetch YouTube comments you agree to be bound by the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>.</p>
    <p>You are responsible for your giveaway: its rules, eligibility checks, prizes, taxes, and compliance with local law and the platform’s own promotion rules. Only import lists you are allowed to use.</p>
    <p>The tool is provided as is. Platforms may not return every comment, so check the completeness notice before you draw.</p>
    <Contact />
  </div>;
}
