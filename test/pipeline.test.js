// Runs the real pipeline and a real in-memory Postgres. Only OpenAI and Wikipedia are replaced.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as C from '../lib/catalogue.js';
import { openEmbedded } from '../lib/db.js';
import { processJobs } from '../lib/jobs.js';
import { runPipeline } from '../lib/pipeline.js';

let db;
before(async () => { db = await openEmbedded(); });
after(() => db.close());

const src = [
  'An octopus has three hearts that pump blue blood.', 'An octopus can squeeze through very tiny gaps.',
  'An octopus can change its colour in a flash.', 'An octopus has nine brains in total, scientists say.',
  'Some octopuses carry a venom that can kill.',
].map((text, i) => ({ id: i + 1, text, section: 'Introduction', url: 'https://example.org', revision: 1 }));

const wiki = (over = {}) => ({
  resolve: async () => ({ key: 'Q1', title: 'Octopus', description: 'mollusc', popularity: 9, others: [], ...over.topic }),
  gather: async () => ({ kind: 'general', aliases: over.aliases || ['octopus', 'devilfish'], sentences: over.sentences || src }),
});

// Facts sharing a "tag" get nearly equal vectors, which stands in for similar meaning.
const vec = (tag) => Array.from({ length: 512 }, (_, i) => (i === tag ? 1 : 0.001));
function fakeLlm(facts, { verdicts = {}, tags = {}, same = true, flagged = [], doubts = {} } = {}) {
  const calls = [];
  const spend = (purpose, cost_usd) => calls.push({ purpose, cost_usd });
  return {
    calls,
    async json({ purpose, input }) {
      spend(purpose, 0.001);
      if (purpose === 'generate') return { facts };
      const ids = [...input.matchAll(/id="(\d+)"/g)].map((m) => Number(m[1]));
      if (purpose === 'doubt') return { problems: ids.filter((id) => doubts[id]).map((id) => ({ id, correction: doubts[id] })) };
      if (purpose === 'compare') return { results: ids.map((id) => ({ id, same })) };
      return { results: ids.filter((id) => verdicts[id] !== null).map((id) => ({
        id, reason: 'ok', true: true, safe: true, fits_age: true, clear: true, neutral: true, fun: 4, min_age: 6, mentions_scary: false, ...verdicts[id],
      })) };
    },
    async embed(texts) { spend('embed', 0); return texts.map((t) => vec(tags[t] ?? facts.findIndex((f) => f.text === t))); },
    async moderate(texts) { spend('moderate', 0); return texts.map((t) => (flagged.includes(t) ? ['violence'] : [])); },
  };
}
const F = [
  { text: 'An octopus has three hearts.', evidence: [1] },
  { text: 'An octopus can squeeze through tiny gaps.', evidence: [2] },
  { text: 'An octopus can change colour in a flash.', evidence: [3] },
  { text: 'An octopus has nine brains.', evidence: [4] },
  { text: 'Some octopuses have venom that can kill.', evidence: [5] },
  { text: 'An octopus has seven hearts.', evidence: [1] },
];
const V = { 1: { fun: 5 }, 2: { fun: 3, min_age: 10 }, 3: { fun: 2 }, 4: { true: false, reason: 'myth' }, 5: { mentions_scary: true } };

test('keeps passing facts best first, and gives every rejection a reason', async () => {
  const llm = fakeLlm(F, { verdicts: V });
  const r = await runPipeline(db, { query: 'octopus', llm, wiki: wiki() });
  assert.deepEqual(r.kept.map((f) => f.text), [F[0].text, F[4].text, F[1].text]);
  assert.deepEqual(Object.fromEntries(r.rejected.map((x) => [x.text, x.failed_check])), { [F[2].text]: 'fun', [F[3].text]: 'true', [F[5].text]: 'true' });
  assert.ok(r.rejected.every((x) => x.reason));
  assert.ok(Math.abs(r.kept.reduce((a, f) => a + f.cost_usd, 0) - r.cost_usd) < 1e-9);
  const again = await runPipeline(db, { query: 'octopus', llm: fakeLlm([]), wiki: { ...wiki(), gather: () => assert.fail('a stored topic was downloaded again') } });
  assert.equal(again.replayed, true);
  assert.deepEqual(again.kept.map((f) => f.id), r.kept.map((f) => f.id));
});

test('refuses a stored fact in other words, and one the judge skipped or moderation flagged', async () => {
  const facts = [
    { text: 'Octopus hearts: there are three.', evidence: [1] },
    { text: 'An octopus has blue blood.', evidence: [1] },
    { text: 'An octopus can squeeze very small.', evidence: [2] },
  ];
  const llm = fakeLlm(facts, { tags: { [facts[0].text]: 0 }, verdicts: { 2: null }, flagged: [facts[2].text] });
  const r = await runPipeline(db, { query: 'octopus', fresh: true, llm, wiki: wiki() });
  assert.equal(r.kept.length, 0);
  assert.deepEqual(Object.fromEntries(r.rejected.map((x) => [x.text, x.failed_check])), { [facts[0].text]: 'new', [facts[1].text]: 'true', [facts[2].text]: 'moderation' });
});

test('drops a fact that matches its source but that the second look corrects', async () => {
  const llm = fakeLlm(F.slice(0, 2), { doubts: { 2: 'Only small ones can' } });
  const r = await runPipeline(db, { query: 'octopus', save: false, llm, wiki: wiki() });
  assert.deepEqual(r.kept.map((f) => f.text), [F[0].text]);
  assert.deepEqual([r.rejected[0].failed_check, r.rejected[0].reason], ['second_look', 'Only small ones can']);
});

test('returns nothing for unknown, thin and unsafe topics without paying for generation', async () => {
  const none = await runPipeline(db, { query: 'zzz', llm: fakeLlm(F), wiki: { resolve: async () => null } });
  const thin = await runPipeline(db, { query: 'thin', llm: fakeLlm(F), wiki: wiki({ topic: { key: 'Q2', title: 'Thin' }, aliases: ['thin'], sentences: src.slice(0, 2) }) });
  const unsafe = await runPipeline(db, { query: 'bad', llm: fakeLlm(F, { flagged: ['Bad: mollusc'] }), wiki: wiki({ topic: { key: 'Q3', title: 'Bad' }, aliases: ['bad'] }) });
  assert.deepEqual([none.status, thin.status, unsafe.status], ['no_topic', 'too_little_source', 'unsafe_topic']);
  assert.deepEqual([none, thin, unsafe].map((r) => r.kept.length + r.cost_usd), [0, 0, 0]);
});

const get = (over) => C.fetchFacts(db, { topic: 'octopus', reader: 'r', limit: 10, ...over });

test('matches synonyms, plurals and misspellings', async () => {
  for (const [topic, how] of [['Devilfish', 'name'], ['the octopuses', 'plural'], ['octapus', 'spelling']]) {
    const r = await get({ topic, reader: `m-${how}` });
    assert.equal(r.topic?.name, 'Octopus', topic);
    assert.equal(r.matched_by, how, topic);
  }
});

test('filters by age and strictness, best first', async () => {
  assert.equal((await get({ reader: 'a' })).facts.length, 3);
  assert.deepEqual((await get({ reader: 'b', age: 7 })).facts.map((f) => f.min_age), [6, 6]);
  assert.ok((await get({ reader: 'c', safety: 'strict' })).facts.every((f) => f.strict_ok));
});

test('never repeats a fact to a reader, even across simultaneous requests', async () => {
  const many = await Promise.all(Array.from({ length: 5 }, () => get({ reader: 'd', limit: 1 })));
  const ids = many.flatMap((r) => r.facts.map((f) => f.id));
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 3);
  assert.equal((await get({ reader: 'd' })).status, 'nothing_new');
});

test('one name with two meanings gives the best known first and lists the other', async () => {
  for (const [key, title, popularity] of [['Q10', 'Mercury (planet)', 50], ['Q11', 'Mercury (element)', 90]]) {
    const facts = [{ text: `${title} is an amazing thing.`, evidence: [1] }];
    await runPipeline(db, { query: title, llm: fakeLlm(facts, { tags: { [facts[0].text]: popularity } }), wiki: wiki({ topic: { key, title, popularity }, aliases: ['mercury', title.toLowerCase().replace(/[()]/g, '')] }) });
  }
  const r = await get({ topic: 'Mercury', reader: 'e' });
  assert.equal(r.topic.name, 'Mercury (element)');
  assert.deepEqual(r.other_meanings.map((m) => m.name), ['Mercury (planet)']);
  const other = await get({ topic: 'Mercury', reader: 'e', topicId: r.other_meanings[0].id });
  assert.equal(other.topic.name, 'Mercury (planet)');
});

test('an unknown topic answers at once, is queued once, and is then worked on', async () => {
  const r = await get({ topic: 'axolotl' });
  assert.deepEqual([r.status, r.queued, r.facts.length], ['pending', true, 0]);
  assert.equal((await get({ topic: 'Axolotl!' })).queued, false);
  const done = [];
  await processJobs(db, { max: 9, run: async (_, { query }) => { done.push(query); if (query === 'octapus') throw new Error('boom'); return { status: 'done', kept: [] }; } });
  assert.deepEqual(done.sort(), ['axolotl', 'octapus']);
  const jobs = await db.query('SELECT query, status, detail FROM jobs ORDER BY query');
  assert.deepEqual(jobs.map((j) => j.status), ['done', 'failed']);
  assert.equal(jobs[1].detail, 'boom');
});

test('a pulled fact disappears at once, keeps its audit trail, and cannot come back reworded', async () => {
  const { facts } = await get({ reader: 'f' });
  const target = facts.find((f) => f.text === F[0].text);
  assert.equal(await C.pull(db, target.id, 'Found to be wrong'), 'pulled');
  assert.equal(await C.pull(db, target.id, 'again'), 'already_pulled');
  assert.equal(await C.pull(db, 999999, 'x'), 'not_found');
  assert.ok(!(await get({ reader: 'g' })).facts.some((f) => f.id === target.id));
  const record = await C.audit(db, target.id);
  assert.equal(record.status, 'pulled');
  assert.deepEqual(record.pulls.map((p) => p.reason), ['Found to be wrong']);
  assert.ok(record.evidence.length && record.checks.true.pass && record.judge_model);
  const reworded = [{ text: 'Octopuses have three hearts inside.', evidence: [1] }];
  const r = await runPipeline(db, { query: 'octopus', fresh: true, llm: fakeLlm(reworded, { tags: { [reworded[0].text]: 0 } }), wiki: wiki() });
  assert.equal(r.rejected[0].failed_check, 'new');
});
