import { PLATFORMS } from '../../shared/platforms.ts';
import { Start } from '../start.tsx';
import { Link } from '../ui.tsx';

const FAQ = [
  ['Is the draw really random?', 'Winners are picked with your browser’s cryptographically secure random generator, with an unbiased method, from the eligible list you can see. Each draw records the rules, the list and a fingerprint of that list.'],
  ['Can it fetch every comment?', 'Not always. Platforms can hold, filter or remove comments, and those are not returned. The app compares what it read with the platform’s own total and tells you when they differ.'],
  ['Why do some platforms need a file?', 'Comment access is only offered through each platform’s official API, and several of them do not offer it for public posts. This site does not scrape pages or ask for your password.'],
  ['Do I need an account?', 'No. Giveaways are saved in your browser on this device. Export anything you want to keep, because clearing browser data removes it.'],
  ['Does it check likes, follows or subscriptions?', 'No. That information is not available for other people’s accounts. Check winners yourself before awarding a prize, and keep backup winners ready.']
];

export function Landing() {
  return <>
    <section className="hero">
      <div className="wrap">
        <h1>Draw giveaway winners you can show your work for</h1>
        <p className="lede">Collect the entries, set the rules in plain sight, and reveal the winners on stream. Every draw leaves a record.</p>
        <Start />
        <div className="hero-ticket ticket" aria-hidden="true">
          <div className="stub"><b>1</b></div>
          <div className="ticket-body"><span className="avatar">★</span><i /><i /><i /></div>
        </div>
      </div>
    </section>
    <section className="wrap band">
      <h2>What works on each platform</h2>
      <table className="support-table">
        <thead><tr><th>Platform</th><th>Content</th><th>How entries get in</th></tr></thead>
        <tbody>{PLATFORMS.map(p => <tr key={p.id}><th scope="row">{p.name}</th><td>{p.formats}</td>
          <td><span className={`badge ${p.method === 'api' ? 'good' : 'neutral'}`}>{p.method === 'api' ? 'Fetched by link' : 'File import'}</span></td></tr>)}</tbody>
      </table>
    </section>
    <section className="wrap band">
      <h2>How it works</h2>
      <ol className="steps">
        <li><h3>Bring the entries</h3><p>Paste a YouTube video or Short link, or import a CSV or text file.</p></li>
        <li><h3>Set the rules</h3><p>One entry per person, keywords, deadlines, tagged friends, blocked users. See who is out and why.</p></li>
        <li><h3>Draw and reveal</h3><p>Up to 100 winners and 100 backups, revealed one at a time or all together.</p></li>
        <li><h3>Keep the proof</h3><p>Export the results and the exact entry list, or post the winner image.</p></li>
      </ol>
    </section>
    <section className="wrap band faq">
      <h2>Questions</h2>
      {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      <p><Link to="/new" className="button">Start a giveaway</Link></p>
    </section>
  </>;
}
