import { randomUUID } from 'node:crypto';
import { AGE_FLOORS, currentModels, JUDGE_BATCH, judgeModel, MAX_CANDIDATES, MAX_FACTS, MIN_FUN, PIPELINE_VERSION } from './config.js';
import { nearest, saveFact, saveTopic } from './catalogue.js';
import { codeCheck, markStory, plainOpening, widenEvidence } from './checks.js';
import { createLlm } from './llm.js';
import * as P from './prompts.js';
import { normFact, normTopic, numbersIn } from './text.js';
import * as wikipedia from './wiki.js';

const MIN_SENTENCES = 4;
const MAYBE_SAME = 0.7; // below this, two facts are treated as different
const SURELY_SAME = 0.95; // above this, with equal numbers, no model is asked
const CHECKS = ['true', 'safe', 'fits_age', 'clear', 'neutral'];

export const cosine = (a, b) => {
  let dot = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; x += a[i] ** 2; y += b[i] ** 2; }
  return dot / Math.sqrt(x * y);
};
const sameNumbers = (a, b) => [...numbersIn(a)].sort().join() === [...numbersIn(b)].sort().join();

export const describe = (topic, kind) => `Topic: ${topic.title}\nDescription: ${topic.description}\nKind: ${kind}`;

/** Judges facts of one topic. Also used by the evaluation, so it tests the real judge. */
export async function askJudge(llm, about, facts, use = currentModels().judge) {
  const batches = Array.from({ length: Math.ceil(facts.length / JUDGE_BATCH) }, (_, i) => facts.slice(i * JUDGE_BATCH, (i + 1) * JUDGE_BATCH));
  return (await Promise.all(batches.map((b) => judgeBatch(llm, about, b, use)))).flat();
}

async function judgeBatch(llm, about, facts, use) {
  const out = await llm.json({
    purpose: 'judge', ...use, maxTokens: 6000, schema: P.JUDGE_SCHEMA, instructions: P.JUDGE,
    input: `${about}\n\n${facts.map((f) => `<fact id="${f.id}">\n${f.text}\nEvidence: ${f.evidence.join(' ')}\n</fact>`).join('\n')}`,
  });
  return out.results;
}

/**
 * A stronger model looks for facts that match their source but are still wrong or misleading,
 * which the judge cannot see. Returns a map from fact id to the correction.
 */
export async function askDoubts(llm, about, facts, use = currentModels().checker) {
  const out = await llm.json({
    purpose: 'doubt', ...use, maxTokens: 6000, schema: P.DOUBT_SCHEMA, instructions: P.DOUBT,
    input: `${about}\n\n${facts.map((f) => `<statement id="${f.id}">${f.text}</statement>`).join('\n')}`,
  });
  return new Map(out.problems.map((p) => [p.id, p.correction]));
}

/** Whether two facts say the same thing, for a list of pairs. No answer counts as the same. */
export async function askSame(llm, pairs) {
  const out = await llm.json({
    purpose: 'compare', model: judgeModel(), maxTokens: 2000, schema: P.COMPARE_SCHEMA, instructions: P.COMPARE,
    input: pairs.map(([a, b], i) => `<pair id="${i + 1}">\nA: ${a}\nB: ${b}\n</pair>`).join('\n'),
  });
  const same = new Map(out.results.map((r) => [r.id, r.same]));
  return pairs.map((_, i) => same.get(i + 1) ?? true);
}

/** The judge's verdict as one failed check, or null when the fact passes. */
export const failedCheck = (v) => (!v ? 'true' : CHECKS.find((k) => !v[k]) || (v.fun < MIN_FUN ? 'fun' : null));

const running = new Map();

/**
 * Topic in, checked facts out.
 * save: store kept facts and refuse repeats of stored ones. Without it, nothing is added to the catalogue.
 * fresh: do the work again even if this topic already has a finished run.
 */
export async function runPipeline(db, { query, save = true, fresh = false, llm, wiki = wikipedia, models = currentModels() }) {
  const started = Date.now();
  const id = randomUUID();
  llm ??= createLlm(db, id);

  const topic = await wiki.resolve(query);
  const base = {
    run_id: id, query, topic: topic?.title ?? null, description: topic?.description ?? '',
    other_meanings: topic?.others ?? [], replayed: false,
    generator_model: models.generator.model, judge_model: models.judge.model, checker_model: models.checker.model,
  };
  if (!topic) return finish(db, base, { status: 'no_topic', save, started, llm });

  // Two requests for one topic share the work instead of paying twice.
  const key = `${topic.key}:${save}`;
  if (!fresh && running.has(key)) return running.get(key);
  const work = produce(db, { base, topic, save, fresh, llm, wiki, started, models });
  if (fresh) return work;
  running.set(key, work);
  try {
    return await work;
  } finally {
    running.delete(key);
  }
}

async function finish(db, base, { status, save, started, llm, topicId = null, kept = [], rejected = [] }) {
  const cost = llm.calls.reduce((a, c) => a + c.cost_usd, 0);
  const result = {
    ...base, status, kept, rejected,
    pipeline_version: PIPELINE_VERSION,
    cost_usd: cost,
    cost_per_1000_kept_usd: kept.length ? (cost / kept.length) * 1000 : null,
    cost_by_step: Object.fromEntries(Object.entries(Object.groupBy(llm.calls, (c) => c.purpose))
      .map(([k, v]) => [k, v.reduce((a, c) => a + c.cost_usd, 0)])),
    ms: Date.now() - started,
  };
  await db.query(
    `INSERT INTO runs (id, topic_id, query, mode, status, pipeline_version, generator_model, judge_model, result, cost_usd, ms)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)`,
    [base.run_id, topicId, base.query, save ? 'save' : 'dry', status, PIPELINE_VERSION, result.generator_model,
      result.judge_model, JSON.stringify(result), cost, result.ms],
  );
  return result;
}

async function produce(db, { base, topic, save, fresh, llm, wiki, started, models }) {
  // The typed text becomes a name for the topic, so a misspelling matches directly next time.
  const typed = normTopic(base.query);
  if (save && !fresh) {
    const [last] = await db.query(
      `SELECT r.result, r.topic_id FROM runs r JOIN topics t ON t.id = r.topic_id
       WHERE t.source_key = $1 AND r.mode = 'save' AND r.status = 'done'
       ORDER BY r.created_at DESC LIMIT 1`,
      [topic.key],
    );
    if (last) {
      if (typed) await db.query('INSERT INTO aliases (alias, topic_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [typed, last.topic_id]);
      return { ...last.result, query: base.query, replayed: true };
    }
  }
  const source = await wiki.gather(topic);
  base.source_ms = Date.now() - started; // finding the topic and downloading its text
  const topicId = save ? await saveTopic(db, topic, [...new Set([...source.aliases, typed].filter(Boolean))]) : null;
  const end = (status, extra) => finish(db, base, { status, save, started, llm, topicId, ...extra });

  if (source.sentences.length < MIN_SENTENCES) return end('too_little_source');
  const [topicFlags] = await llm.moderate([`${topic.title}: ${topic.description}`]);
  if (topicFlags.length) return end('unsafe_topic');

  // Propose.
  const about = describe(topic, source.kind);
  const bySection = Object.entries(Object.groupBy(source.sentences, (s) => s.section))
    .map(([section, list]) => `## ${section}\n${list.map((s) => `[${s.id}] ${s.text}`).join('\n')}`).join('\n');
  const made = await llm.json({
    purpose: 'generate', ...models.generator, maxTokens: 3000, schema: P.GENERATE_SCHEMA,
    instructions: P.GENERATE.replace('{max}', MAX_CANDIDATES), input: `${about}\n\n<source>\n${bySection}\n</source>`,
  });
  const byId = new Map(source.sentences.map((s) => [s.id, s]));
  const candidates = made.facts.slice(0, MAX_CANDIDATES).map((f, i) => ({
    id: i + 1, text: plainOpening(String(f.text).trim().replace(/\s+/g, ' '), f.about), evidence: [...new Set(f.evidence)], checks: {},
  }));

  const rejected = [];
  const reject = (c, check, reason) => {
    c.checks[check] = { pass: false, by: c.checks[check]?.by || 'code', reason };
    rejected.push({ c, check, reason });
  };

  // Free checks first, so the judge is only paid for plausible candidates.
  const plausible = candidates.filter((c) => {
    c.evidence = widenEvidence(c, byId);
    const bad = codeCheck(c, byId);
    if (bad) reject(c, bad.check, bad.reason);
    return !bad;
  });

  // Judge, plus a separate moderation model for safety.
  let passed = [];
  if (plausible.length) {
    const [verdict, flags] = await Promise.all([
      askJudge(llm, about, plausible.map((c) => ({ id: c.id, text: c.text, evidence: c.evidence.map((e) => byId.get(e).text) })), models.judge),
      llm.moderate(plausible.map((c) => c.text)),
    ]);
    const verdicts = new Map(verdict.map((r) => [r.id, r]));
    passed = plausible.filter((c, i) => {
      const v = verdicts.get(c.id);
      if (!v) return reject(c, 'true', 'The judge returned no verdict'), false;
      for (const k of CHECKS) c.checks[k] = { pass: v[k], by: models.judge.model, reason: v.reason };
      c.checks.fun = { pass: v.fun >= MIN_FUN, by: models.judge.model, score: v.fun, reason: v.reason };
      c.checks.moderation = { pass: !flags[i].length, by: 'omni-moderation-latest', reason: flags[i].join(', ') || 'Not flagged' };
      const failed = [...CHECKS, 'fun', 'moderation'].find((k) => !c.checks[k].pass);
      if (failed) return reject(c, failed, c.checks[failed].reason), false;
      if (source.kind === 'fiction' && v.inside_story) {
        const marked = markStory(c.text);
        if (!marked) return reject(c, 'true', 'A story detail that does not say it is fiction'), false;
        c.text = marked;
      }
      c.min_age = AGE_FLOORS.includes(v.min_age) ? v.min_age : 10;
      c.strict_ok = !v.mentions_scary;
      // Fun leads. Easier wording and extra evidence break ties.
      c.score = v.fun * 10 - (c.min_age - 6) / 2 + Math.min(c.evidence.length, 3) * 0.1;
      return true;
    });
  }
  passed.sort((a, b) => b.score - a.score || a.id - b.id);

  // Refuse repeats, within this batch and against the catalogue.
  const vectors = await llm.embed(passed.map((c) => c.text));
  passed.forEach((c, i) => { c.embedding = vectors[i]; });
  const pairs = [];
  for (const [i, c] of passed.entries()) {
    for (const other of passed.slice(0, i)) {
      pairs.push({ c, other, text: other.text, similarity: cosine(c.embedding, other.embedding) });
    }
    if (save) for (const f of await nearest(db, c.embedding)) pairs.push({ c, stored: String(f.id), text: f.text, similarity: f.similarity });
  }
  const close = pairs.filter((p) => p.similarity >= MAYBE_SAME);
  for (const p of close) {
    p.same = normFact(p.c.text) === normFact(p.text) || (p.similarity >= SURELY_SAME && sameNumbers(p.c.text, p.text));
  }
  const ask = close.filter((p) => !p.same);
  if (ask.length) {
    const same = await askSame(llm, ask.map((p) => [p.c.text, p.text]));
    ask.forEach((p, i) => { p.same = same[i]; });
  }

  const doubts = passed.length ? await askDoubts(llm, about, passed, models.checker) : new Map();
  const kept = [];
  for (const c of passed) {
    if (doubts.has(c.id)) {
      c.checks.second_look = { pass: false, by: models.checker.model };
      reject(c, 'second_look', doubts.get(c.id));
      continue;
    }
    const repeat = close.find((p) => p.c === c && p.same && (p.stored || kept.includes(p.other)));
    if (repeat) {
      reject(c, 'new', `Repeats ${repeat.stored ? `stored fact ${repeat.stored}` : 'another candidate'}: "${repeat.text}"`);
    } else if (kept.length === MAX_FACTS) {
      reject(c, 'limit', `Passed every check, but ${MAX_FACTS} better facts were already kept`);
    } else {
      c.checks.second_look = { pass: true, by: models.checker.model, reason: 'Found nothing an expert would correct' };
      c.checks.new = { pass: true, by: 'embedding', reason: 'No stored fact or candidate says the same thing' };
      kept.push(c);
    }
  }

  const evidence = (c) => c.evidence.filter((e) => byId.has(e)).map((e) => {
    const { text, section, url, revision } = byId.get(e);
    return { text, section, url, revision };
  });
  // A kept fact carries its share of the whole run, rejected candidates included.
  const spent = llm.calls.reduce((a, x) => a + x.cost_usd, 0);
  const share = kept.length ? spent / kept.length : 0;
  const stored = [];
  for (const c of kept) {
    const fact = {
      text: c.text, score: c.score, min_age: c.min_age, strict_ok: c.strict_ok,
      evidence: evidence(c), checks: c.checks, cost_usd: share,
    };
    if (save) {
      fact.id = await saveFact(db, topicId, base.run_id, { ...fact, embedding: c.embedding });
      if (!fact.id) {
        reject(c, 'new', 'The same text is already stored');
        continue;
      }
    }
    stored.push(fact);
  }
  return end('done', {
    kept: stored,
    rejected: rejected.map(({ c, check, reason }) => ({ text: c.text, failed_check: check, reason, evidence: evidence(c), checks: c.checks })),
  });
}
