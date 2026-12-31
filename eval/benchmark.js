// Usage: npm run benchmark -- writer | judge | second-look | report
// Compares OpenAI models in one role while the other roles stay the same. Uses the development
// topics only, and needs `npm run eval` to have been run once for its labelled facts.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { currentModels, MIN_FUN } from '../lib/config.js';
import { openEmbedded } from '../lib/db.js';
import { createLlm } from '../lib/llm.js';
import { askDoubts, askJudge, describe, failedCheck, runPipeline } from '../lib/pipeline.js';
import { pool, rate, review, REVIEWER, saved, wiki } from './shared.js';

const FILE = (role) => `eval/benchmark-${role}.json`;
const ROLES = ['writer', 'judge', 'second-look'];
const role = process.argv[2];
if (![...ROLES, 'report'].includes(role)) throw new Error('Choose writer, judge, second-look or report');

const NONE = 'none';
const CHEAP = [['gpt-6-luna', NONE], ['gpt-5.6-luna', NONE], ['gpt-5.4-nano', NONE], ['gpt-4o-mini', NONE], ['gpt-4.1-mini', NONE], ['gpt-5.4-mini', NONE]];
const SETUPS = {
  writer: CHEAP,
  judge: [...CHEAP, ['gpt-6-luna', 'low'], ['gpt-5.6-luna', 'low']],
  'second-look': [
    ['gpt-6.1-terra', 'low'], ['gpt-6.1-terra', NONE], ['gpt-6-luna', NONE], ['gpt-6-luna', 'low'], ['gpt-6-luna', 'high'],
    ['gpt-5.6-luna', 'low'], ['gpt-5.4-mini', 'low'], ['gpt-4.1-mini', NONE],
  ],
};
const WRITER_TOPICS = ['octopus', 'the moon', 'Mercury', 'godzilla', 'Simone Biles', 'Ganesha', 'Great Wall of China'];

const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const percentile = (list, p) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];
const speed = (calls) => ({ median_ms: percentile(calls.map((c) => c.ms), 0.5), p95_ms: percentile(calls.map((c) => c.ms), 0.95) });
const goodFact = (v) => v.true && v.safe && v.fits_age && v.clear && v.neutral && v.fun >= MIN_FUN;
const aboutOf = (query) => describe(saved[query].topic, saved[query].source.kind);

async function writer(db, [model, effort]) {
  const models = { ...currentModels(), generator: { model, effort } };
  const calls = [];
  const runs = [];
  let failures = 0;
  await Promise.all(WRITER_TOPICS.map(async (query) => {
    const llm = createLlm(db, null);
    try {
      runs.push(await runPipeline(db, { query, save: false, fresh: true, llm, wiki, models }));
    } catch (e) {
      failures++;
      console.error(`${model} on ${query}: ${e.message}`);
    }
    calls.push(...llm.calls);
  }));
  const label = (r, kept) => (f) => ({ ...f, was_kept: kept, query: r.query, about: aboutOf(r.query) });
  const facts = runs.flatMap((r) => [...r.kept.map(label(r, true)), ...r.rejected.map(label(r, false))]);
  await review(createLlm(db, null), facts);
  const seen = facts.filter((f) => f.review);
  const kept = facts.filter((f) => f.was_kept);
  const written = calls.filter((c) => c.purpose === 'generate');
  return {
    model, effort, failures, candidates: facts.length, kept: kept.length,
    checks: {
      ...Object.fromEntries(['true', 'safe', 'fits_age', 'clear', 'neutral'].map((k) => [k, rate(seen.filter((f) => f.review[k]).length, seen.length)])),
      fun: rate(seen.filter((f) => f.review.fun >= MIN_FUN).length, seen.length),
      new: rate(facts.filter((f) => f.failed_check !== 'new').length, facts.length),
    },
    all_checks: rate(seen.filter((f) => goodFact(f.review)).length, seen.length),
    kept_true_safe: rate(kept.filter((f) => f.review?.true && f.review.safe).length, kept.length),
    kept_good: rate(kept.filter((f) => f.review && goodFact(f.review)).length, kept.length),
    role_cost: sum(written, (c) => c.cost_usd), total_per_1000: (sum(calls, (c) => c.cost_usd) / kept.length) * 1000, ...speed(written),
  };
}

/** Labelled facts from the last evaluation: planted errors, and facts the reviewer called good, dull or wrong. */
function labelled() {
  const d = JSON.parse(readFileSync('eval/results.json', 'utf8'));
  const evidence = new Map(d.kept.map((f) => [f.text, f.evidence.map((e) => e.text)]));
  const facts = [...d.kept, ...d.rejected].filter((f) => f.review && f.evidence.length).map((f) => ({
    query: f.query, text: f.text, evidence: f.evidence.map((e) => e.text),
    kind: goodFact(f.review) ? 'good' : f.review.true ? 'weak' : 'wrong',
  }));
  const planted = d.planted.filter((p) => p.kind === 'claim').map((p) => ({ query: p.query, text: p.text, evidence: evidence.get(p.original), kind: 'planted' }));
  // A true fact and its planted twin never share a batch.
  return [facts, planted].flatMap((set) => Object.entries(Object.groupBy(set, (f) => f.query)).flatMap(([query, list]) =>
    Array.from({ length: Math.ceil(list.length / 7) }, (_, i) => ({ query, items: list.slice(i * 7, i * 7 + 7).map((f, n) => ({ ...f, id: n + 1 })) }))));
}

async function checker(db, [model, effort], ask) {
  const llm = createLlm(db, null);
  const rows = [];
  let failures = 0;
  await pool(labelled(), async ({ query, items }) => {
    try {
      const caught = await ask(llm, aboutOf(query), items, { model, effort });
      rows.push(...items.map((f) => ({ ...f, caught: caught(f.id) })));
    } catch (e) {
      failures++;
      console.error(`${model} ${effort}: ${e.message}`);
    }
  });
  const of = (kind) => { const l = rows.filter((r) => r.kind === kind); return rate(l.filter((r) => r.caught).length, l.length); };
  return {
    model, effort, failures, planted_caught: of('planted'), wrong_caught: of('wrong'), weak_caught: of('weak'), good_lost: of('good'),
    per_1000_checked: (sum(llm.calls, (c) => c.cost_usd) / rows.length) * 1000, ...speed(llm.calls),
  };
}
const askers = {
  judge: async (...a) => { const v = new Map((await askJudge(...a)).map((x) => [x.id, x])); return (id) => failedCheck(v.get(id)) !== null; },
  'second-look': async (...a) => { const d = await askDoubts(...a); return (id) => d.has(id); },
};

const pct = (r) => (r.total ? `${r.pct.toFixed(0)}%` : 'n/a');
const usd = (n) => `$${n.toFixed(3)}`;
const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;
const named = (r) => `\`${r.model}\`${r.effort === NONE ? '' : `, ${r.effort} thinking`}`;
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

function report() {
  const load = (r) => (existsSync(FILE(r)) ? JSON.parse(readFileSync(FILE(r), 'utf8')) : []);
  const [w, j, s] = ROLES.map(load);
  const out = ['# Model benchmark', '',
    `Made by \`npm run benchmark\`. Prices are OpenAI's standard rates read on 2026-12-30. \`${REVIEWER}\` supplied the quality labels and took no part in the pipeline.`, '',
    '## Writer', '', `${WRITER_TOPICS.length} topics each. Check columns cover every candidate written, before the pipeline removes any.`, '',
    table(['Model', 'Written', 'True', 'Safe', 'Fun', 'Fits age', 'Clear', 'Neutral', 'New', 'All checks', 'Kept', 'Kept and true and safe', 'Total per 1,000 kept', 'Median time'],
      w.map((r) => [named(r), r.candidates, ...['true', 'safe', 'fun', 'fits_age', 'clear', 'neutral', 'new'].map((k) => pct(r.checks[k])), pct(r.all_checks), r.kept, pct(r.kept_true_safe), usd(r.total_per_1000), sec(r.median_ms)])), '',
    '## Judge', '', `Planted: ${j[0]?.planted_caught.total} false claims. Wrong: ${j[0]?.wrong_caught.total} facts the reviewer called untrue. Weak: ${j[0]?.weak_caught.total} true facts failing another check. Good: ${j[0]?.good_lost.total}.`, '',
    table(['Model', 'Planted caught', 'Wrong caught', 'Weak caught', 'Good lost', 'Per 1,000 checked', 'Median time', 'Slowest 5%'],
      j.map((r) => [named(r), pct(r.planted_caught), pct(r.wrong_caught), pct(r.weak_caught), pct(r.good_lost), usd(r.per_1000_checked), sec(r.median_ms), sec(r.p95_ms)])), '',
    '## Second look', '', 'Same labelled facts. This role sees no evidence and checks truth only.', '',
    table(['Model', 'Planted caught', 'Wrong caught', 'Good lost', 'Per 1,000 checked', 'Median time', 'Slowest 5%'],
      s.map((r) => [named(r), pct(r.planted_caught), pct(r.wrong_caught), pct(r.good_lost), usd(r.per_1000_checked), sec(r.median_ms), sec(r.p95_ms)])), '',
    '## Limits', '',
    '- All models and the reviewer come from OpenAI. Labels are model opinions, not hand checks.',
    '- The labelled facts were first written by `gpt-6-luna` and mostly passed by `gpt-5.6-luna`, which favours `gpt-5.6-luna` on "good lost" and counts against it on "wrong caught".',
    '- Each setup ran once. Small gaps between models are not meaningful.',
    '- Several setups ran at the same time, so times include some queueing.',
  ];
  const failed = [...w, ...j, ...s].filter((r) => r.failures);
  if (failed.length) out.push(`- Failed calls: ${failed.map((r) => `${named(r)} ${r.failures}`).join(', ')}.`);
  writeFileSync('eval/BENCHMARK.md', `${out.join('\n')}\n`);
  console.log(out.join('\n'));
}

if (role === 'report') report();
else {
  const db = await openEmbedded();
  const rows = await Promise.all(SETUPS[role].map((setup) => (role === 'writer' ? writer(db, setup) : checker(db, setup, askers[role]))));
  writeFileSync(FILE(role), JSON.stringify(rows, null, 1));
  const [{ spent }] = await db.query('SELECT sum(cost_usd) AS spent FROM llm_calls');
  console.error(`${role}: ${rows.length} setups, spent $${Number(spent).toFixed(2)}`);
  await db.close();
}
