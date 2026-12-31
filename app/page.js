'use client';
import { useEffect, useRef, useState } from 'react';

const money = (n) => (n == null ? 'n/a' : `$${n.toFixed(n < 0.01 ? 5 : 2)}`);

async function call(url, options) {
  const r = await fetch(url, options);
  const body = await r.json().catch(() => ({ error: 'The server sent an unreadable reply' }));
  if (!r.ok) throw new Error(body.error || `Error ${r.status}`);
  return { body, timing: r.headers.get('server-timing')?.match(/dur=([\d.]+)/)?.[1] };
}

function useCall() {
  const [state, set] = useState({});
  const run = async (fn) => {
    set({ busy: true });
    try {
      set({ data: await fn() });
    } catch (e) {
      set({ error: e.message });
    }
  };
  return [state, run];
}

const label = (check) => check.replace('_', ' ');

function Proof({ fact }) {
  return (
    <details className="small">
      <summary>Why we trust it</summary>
      {fact.evidence.map((e, i) => (
        <blockquote key={i}>{e.text} <a href={e.url} target="_blank" rel="noreferrer">Source</a></blockquote>
      ))}
      <ul className="checks">
        {Object.entries(fact.checks).map(([name, c]) => (
          <li key={name}><b>{label(name)}: {c.pass ? 'pass' : 'fail'}{c.score ? `, ${c.score} of 5` : ''}.</b> {c.reason} ({c.by})</li>
        ))}
        <li><b>cost:</b> {money(fact.cost_usd)}</li>
      </ul>
    </details>
  );
}

const WHY_NONE = {
  no_topic: 'No matching topic was found, so there are no facts.',
  too_little_source: 'Too little is written about this topic to check facts.',
  unsafe_topic: 'This topic is not suitable for young readers.',
  done: 'No candidate passed every check.',
};

function Ask({ id, name, placeholder, busy, action, working, onSubmit, children }) {
  return (
    <form onSubmit={onSubmit}>
      <div className="ask">
        <label className="hidden" htmlFor={id}>{name}</label>
        <input id={id} name="topic" required maxLength={80} placeholder={placeholder} />
        <button disabled={busy}>{busy ? working : action}</button>
      </div>
      {children}
    </form>
  );
}

/** Real outcomes from an octopus run: three facts that passed and one that did not. */
const EXAMPLE = [
  ['Three hearts', 'The source says so', 'Kept'],
  ['Blood that looks blue', 'The source says so', 'Kept'],
  ['Suckers that can taste', 'The source says so', 'Kept'],
  ['180,000 eggs from a giant Pacific octopus', 'The source did not name the species', 'Rejected'],
];

function Fetch() {
  const [{ busy, data, error }, run] = useCall();
  const [reader, setReader] = useState('');
  const results = useRef(null);
  useEffect(() => { results.current?.scrollIntoView({ block: 'nearest' }); }, [data, error]);
  useEffect(() => setReader(`reader-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`), []);
  const r = data?.body;
  const submit = (e) => {
    e.preventDefault();
    const q = new URLSearchParams(new FormData(e.currentTarget));
    run(() => call(`/api/facts?${q}`));
  };
  return (
    <div id="read">
      <div className="wrap hero">
        <div>
          <p className="kicker">For readers aged 6 to 12</p>
          <h1>True, surprising facts for curious kids</h1>
          <p className="lead">Pick a topic and get three checked facts. Ask again for new ones, never a repeat.</p>
          <Ask id="read-topic" name="Topic to read about" placeholder="octopus" busy={busy} action="Get facts" working="Getting facts…" onSubmit={submit}>
            <details>
              <summary>Options</summary>
              <div className="options">
                <label>Reader<input name="reader" required pattern="[A-Za-z0-9_\-]{1,64}" value={reader} onChange={(e) => setReader(e.target.value)} /></label>
                <label>Age<select name="age" defaultValue="12">{[6, 7, 8, 9, 10, 11, 12].map((a) => <option key={a}>{a}</option>)}</select></label>
                <label>Safety<select name="safety"><option value="standard">Standard</option><option value="strict">Strict</option></select></label>
              </div>
            </details>
          </Ask>
        </div>
        <div className="panel">
          <h2>What happens to a fact</h2>
          <p className="muted">One AI writes it. Others try to prove it wrong.</p>
          <ol>{EXAMPLE.map(([fact, why, result]) => (
            <li key={fact}><div><b>{fact}</b><span className="small muted">{why}</span></div><span className={result === 'Kept' ? 'tag' : 'tag no'}>{result}</span></li>
          ))}</ol>
        </div>
      </div>
      <div aria-live="polite" className="wrap">
        {(error || r) && <div className="results" ref={results}>
          {error && <p className="message bad">{error}</p>}
          {r && <>
            {r.topic && <h2>{r.topic.name}</h2>}
            {r.status === 'pending' && <p className="message">No facts on this topic yet. We have added it to the list, so try again shortly.</p>}
            {r.status === 'nothing_new' && <p className="message">You have read every fact we have here for these options.</p>}
            {r.facts.length > 0 && <ol className="facts">{r.facts.map((f) => (
              <li key={f.id}><p className="fact">{f.text}</p><p className="small muted">Ages {f.min_age} and up · <a href={`/api/facts/${f.id}`} target="_blank" rel="noreferrer">Full record</a></p></li>
            ))}</ol>}
            <p className="foot small muted">{r.matched_by && `Matched by ${r.matched_by}. `}Answered in {Number(data.timing).toFixed(0)} ms.{r.other_meanings.length > 0 && ` Other meanings: ${r.other_meanings.map((m) => m.name).join(', ')}.`}</p>
          </>}
        </div>}
      </div>
    </div>
  );
}

function Generate() {
  const [{ busy, data, error }, run] = useCall();
  const r = data?.body;
  const submit = (e) => {
    e.preventDefault();
    const topic = new FormData(e.currentTarget).get('topic');
    run(() => call('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ topic }) }));
  };
  return (
    <section id="make" className="make"><div className="wrap">
      <h2>Make facts on a new topic</h2>
      <p className="intro">We find sources, write facts and check every one. It can take a minute or more.</p>
      <Ask id="make-topic" name="Topic to make facts about" placeholder="volcanoes" busy={busy} action="Make facts" working="Checking facts…" onSubmit={submit} />
      <div aria-live="polite">
        {error && <p className="message bad">{error}</p>}
        {r && <div className="results">
          <h3>{r.topic || r.query}</h3>
          <p className="small muted">
            {r.kept.length} kept, {r.rejected.length} rejected · {money(r.cost_usd)} · {(r.ms / 1000).toFixed(0)} s{r.replayed && ' · saved result'}
            {r.other_meanings.length > 0 && ` · other meanings: ${r.other_meanings.map((m) => m.title).join(', ')}`}
          </p>
          {!r.kept.length && <p className="message">{WHY_NONE[r.status]}</p>}
          {r.kept.length > 0 && <ol className="facts">{r.kept.map((f) => <li key={f.text}><p className="fact">{f.text}</p><Proof fact={f} /></li>)}</ol>}
          {r.rejected.length > 0 && (
            <details>
              <summary>Show {r.rejected.length} rejected</summary>
              <ul className="facts">{r.rejected.map((f, i) => <li key={i}><p>{f.text}</p><p className="small muted"><span className="bad">Failed {label(f.failed_check)}.</span> {f.reason}</p></li>)}</ul>
            </details>
          )}
        </div>}
      </div>
    </div></section>
  );
}

export default function Page() {
  return (
    <>
      <header><div className="wrap">
        <a href="#read" className="brand">Fun Facts</a>
        <a href="#make" className="outline">Make facts</a>
      </div></header>
      <main><Fetch /><Generate /></main>
      <footer><div className="wrap">Facts come from Wikipedia and are checked by AI, so mistakes are possible.</div></footer>
    </>
  );
}
