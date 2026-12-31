// Fetch latency under load. No model is called.
//   node eval/load.js                     made-up catalogue in an embedded in-memory Postgres
//   node eval/load.js --url https://...   a running site, gently, with topics it already has
// Requests start on a fixed schedule whether or not earlier ones have finished, so a slow server cannot hide its queue.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const SECONDS = 10;
const TOPICS = 20_000;
const PER_TOPIC = 10;
const READERS = 100_000;

let seed = 7;
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rand() * a.length)];
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
const stats = (list) => { const s = list.sort((a, b) => a - b); return [0.5, 0.95, 0.99].map((q) => (s.length ? quantile(s, q).toFixed(1) : 'n/a')); };

/** Varied pronounceable names. With few syllables they all look alike, which makes the spelling search unfairly slow. */
function names() {
  const start = 'b c d f g h j k l m n p r s t v w z ch sh th br cr dr gr pl st tr'.split(' ');
  const middle = 'a e i o u ai ea oo'.split(' ');
  const end = ['', 'n', 'r', 's', 't', 'l', 'm', 'd', 'k'];
  const syllable = () => pick(start) + pick(middle) + pick(end);
  const out = new Set();
  while (out.size < TOPICS) out.add(`${syllable()}${syllable()} ${syllable()}${syllable()}`);
  return [...out];
}

/** 88% exact names, 5% plurals, 5% misspellings, 2% unknown. A few topics get most of the traffic. */
function madeUp(list) {
  const topic = list[Math.floor(list.length * rand() ** 3)];
  const kind = rand();
  if (kind < 0.88) return topic;
  if (kind < 0.93) return `${topic}s`;
  if (kind < 0.98) { const at = 2 + Math.floor(rand() * (topic.length - 4)); return topic.slice(0, at) + topic.slice(at + 1); }
  return `unknown thing ${Math.floor(rand() * 1e6)}`;
}

async function fire(base, rates, topicOf, readers) {
  const rows = [];
  for (const rate of rates) {
    const client = []; const server = []; let failed = 0; const pending = [];
    const begin = performance.now();
    for (let i = 0; i < rate * SECONDS; i++) {
      const due = begin + (i * 1000) / rate;
      const wait = due - performance.now();
      if (wait > 1) await new Promise((r) => setTimeout(r, wait));
      const q = new URLSearchParams({ topic: topicOf(), reader: `load-${Math.floor(rand() * readers)}`, age: pick([8, 10, 12]), safety: pick(['standard', 'strict']), limit: 3 });
      pending.push(fetch(`${base}/api/facts?${q}`).then(async (r) => {
        await r.arrayBuffer();
        if (!r.ok) { failed++; return; }
        client.push(performance.now() - due);
        server.push(Number(r.headers.get('server-timing')?.match(/dur=([\d.]+)/)?.[1]));
      }).catch(() => { failed++; }));
    }
    await Promise.all(pending);
    const achieved = client.length / ((performance.now() - begin) / 1000);
    rows.push([rate, achieved.toFixed(0), client.length, failed, ...stats(server), ...stats(client)]);
  }
  console.log('| Asked per second | Finished per second | Requests | Failed | Server p50 ms | p95 | p99 | Caller p50 ms | p95 | p99 |');
  console.log(`|${'---|'.repeat(10)}`);
  rows.forEach((r) => console.log(`| ${r.join(' | ')} |`));
}

async function host() {
  const { openEmbedded } = await import('../lib/db.js');
  const { fetchFacts } = await import('../lib/catalogue.js');
  const db = await openEmbedded();
  // A fetch never reads the vectors, so the made-up facts leave them empty.
  await db.query('DROP INDEX facts_vec');
  await db.query('ALTER TABLE facts ALTER COLUMN embedding DROP NOT NULL');
  const list = names();
  for (let i = 0; i < list.length; i += 5000) {
    const part = list.slice(i, i + 5000);
    await db.query(`INSERT INTO topics (source_key, name, popularity, next_slot) SELECT n, n, 1, ${PER_TOPIC} FROM unnest($1::text[]) n`, [part]);
  }
  await db.query('INSERT INTO aliases SELECT name, id FROM topics');
  await db.query(`INSERT INTO aliases SELECT 'the ' || name, id FROM topics`);
  await db.query(`INSERT INTO facts (topic_id, slot, text, norm_text, score, min_age, strict_ok, evidence, checks, run_id, cost_usd)
    SELECT t.id, s, 'Made-up fact ' || s || ' about ' || t.name || ', long enough to look like a real one.', t.id || '-' || s,
      random() * 50, (ARRAY[6, 8, 8, 8, 10])[1 + s % 5], s % 5 > 0, '[]', '{}', gen_random_uuid(), 0
    FROM topics t, generate_series(0, ${PER_TOPIC - 1}) s`);
  await db.query('ANALYZE');
  const [{ n }] = await db.query('SELECT count(*)::int AS n FROM facts');
  const server = createServer(async (req, res) => {
    const started = performance.now();
    const q = new URL(req.url, 'http://x').searchParams;
    try {
      const body = JSON.stringify(await fetchFacts(db, { topic: q.get('topic'), reader: q.get('reader'), age: Number(q.get('age')), safety: q.get('safety'), limit: Number(q.get('limit')) }));
      res.setHeader('server-timing', `total;dur=${(performance.now() - started).toFixed(2)}`);
      res.end(body);
    } catch (e) { res.statusCode = 500; res.end(e.message); }
  });
  server.listen(0, '127.0.0.1', () => {
    console.log(`${n.toLocaleString('en')} made-up facts, ${TOPICS.toLocaleString('en')} topics, up to ${READERS.toLocaleString('en')} readers, ${SECONDS} s per rate\n`);
    // The caller is a separate process, so it does not take time from the server.
    spawn(process.execPath, [fileURLToPath(import.meta.url), '--hit', `http://127.0.0.1:${server.address().port}`], { stdio: 'inherit' })
      .on('exit', (code) => process.exit(code ?? 1));
  });
}

if (arg('--hit')) {
  const list = names();
  await fire(arg('--hit'), [10], () => madeUp(list), READERS).then(() => console.log('\n(the first table is a warm-up)\n'));
  await fire(arg('--hit'), [25, 50, 100, 150], () => madeUp(list), READERS);
} else if (arg('--url')) {
  // Only names the site already answers: a misspelling or unknown topic would queue paid work.
  const topics = (arg('--topics') || 'octopus,volcanoes,the moon,mercury,godzilla').split(',');
  await fire(arg('--url').replace(/\/$/, ''), [2, 5, 10, 20], () => pick(topics), 1e9);
} else {
  await host();
}
