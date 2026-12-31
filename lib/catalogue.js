import { normFact, normTopic, singulars } from './text.js';

/** Finds stored topics for typed text: exact name or synonym, then plural, then spelling. */
export async function findTopics(db, query) {
  const norm = normTopic(query);
  if (!norm) return { matched_by: null, topics: [] };
  const forms = [norm, ...singulars(norm)];
  // Only topics that can actually answer. Exact text beats a singular form; then the best-known meaning wins.
  const exact = await db.query(
    `SELECT t.id, t.name, t.description, a.alias
     FROM aliases a JOIN topics t ON t.id = a.topic_id
     WHERE a.alias = ANY($1) AND EXISTS (SELECT 1 FROM facts f WHERE f.topic_id = t.id AND f.status = 'live')
     ORDER BY array_position($1, a.alias), t.popularity DESC, t.id`,
    [forms],
  );
  if (exact.length) {
    const seen = new Set();
    const topics = exact.filter((t) => !seen.has(String(t.id)) && seen.add(String(t.id)));
    return { matched_by: exact[0].alias === norm ? 'name' : 'plural', topics };
  }
  // Short words have too many near neighbours ("mars" and "mark") to guess safely.
  if (norm.length < 5) return { matched_by: null, topics: [] };
  const maxEdits = norm.length >= 8 ? 2 : 1;
  const near = await db.query(
    `SELECT t.id, t.name, t.description, a.alias, levenshtein_less_equal(a.alias, $1, $2) AS edits
     FROM aliases a JOIN topics t ON t.id = a.topic_id
     WHERE a.alias % $1 AND length(a.alias) BETWEEN length($1) - $2 AND length($1) + $2
       AND levenshtein_less_equal(a.alias, $1, $2) <= $2
       AND EXISTS (SELECT 1 FROM facts f WHERE f.topic_id = t.id AND f.status = 'live')
     ORDER BY edits, t.popularity DESC, t.id LIMIT 1`,
    [norm.slice(0, 80), maxEdits],
  );
  return { matched_by: near.length ? 'spelling' : null, topics: near };
}

/** Queues a topic once. Returns true when this call queued it. */
export async function enqueue(db, query) {
  const norm = normTopic(query).slice(0, 80);
  if (!norm) return false;
  const rows = await db.query(
    `INSERT INTO jobs (query) VALUES ($1)
     ON CONFLICT (query) DO UPDATE SET status = 'queued', updated_at = now()
       WHERE jobs.status = 'failed' AND jobs.attempts < 3 AND jobs.updated_at < now() - interval '5 minutes'
     RETURNING query`,
    [norm],
  );
  return rows.length > 0;
}

export async function fetchFacts(db, { topic, reader, age = 12, safety = 'standard', limit = 3, topicId }) {
  const match = await findTopics(db, topic);
  const chosen = topicId ? match.topics.find((t) => String(t.id) === String(topicId)) : match.topics[0];
  // A spelling match is a guess, so also look the typed word up properly for next time.
  const queued = !chosen || match.matched_by === 'spelling' ? await enqueue(db, topic) : false;
  if (!chosen) return { status: 'pending', topic: null, matched_by: null, facts: [], other_meanings: [], queued };

  const facts = await db.query('SELECT * FROM fetch_facts($1,$2,$3,$4,$5)', [reader, chosen.id, age, safety === 'strict', limit]);
  return {
    status: facts.length ? 'ok' : 'nothing_new',
    topic: { id: String(chosen.id), name: chosen.name, description: chosen.description },
    matched_by: match.matched_by,
    facts: facts.map((f) => ({ ...f, id: String(f.id) })),
    other_meanings: match.topics.filter((t) => t !== chosen).map((t) => ({ id: String(t.id), name: t.name, description: t.description })),
    queued,
  };
}

export async function saveTopic(db, topic, aliases) {
  return db.tx(async (t) => {
    const [row] = await t.query(
      `INSERT INTO topics (source_key, name, description, popularity) VALUES ($1,$2,$3,$4)
       ON CONFLICT (source_key) DO UPDATE SET name = excluded.name, description = excluded.description, popularity = excluded.popularity
       RETURNING id`,
      [topic.key, topic.title, topic.description, topic.popularity],
    );
    await t.query('INSERT INTO aliases (alias, topic_id) SELECT unnest($1::text[]), $2 ON CONFLICT DO NOTHING', [aliases, row.id]);
    return row.id;
  });
}

export const toVector = (v) => `[${v.join(',')}]`;

/** Closest stored facts, pulled ones included, so a pulled fact cannot return in new words. */
export function nearest(db, embedding, n = 2) {
  return db.query('SELECT id, text, 1 - (embedding <=> $1::vector) AS similarity FROM facts ORDER BY embedding <=> $1::vector LIMIT $2', [
    toVector(embedding), n,
  ]);
}

/** Stores one kept fact. Returns null if the same text is already stored. */
export async function saveFact(db, topicId, runId, f) {
  return db.tx(async (t) => {
    const [{ slot }] = await t.query('UPDATE topics SET next_slot = next_slot + 1 WHERE id = $1 RETURNING next_slot - 1 AS slot', [topicId]);
    const [row] = await t.query(
      `INSERT INTO facts (topic_id, slot, text, norm_text, score, min_age, strict_ok, evidence, checks, run_id, cost_usd, embedding)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12::vector)
       ON CONFLICT (norm_text) DO NOTHING RETURNING id`,
      [topicId, slot, f.text, normFact(f.text), f.score, f.min_age, f.strict_ok, JSON.stringify(f.evidence),
        JSON.stringify(f.checks), runId, f.cost_usd, toVector(f.embedding)],
    );
    return row ? String(row.id) : null;
  });
}

export async function audit(db, id) {
  const [fact] = await db.query(
    `SELECT f.id, f.text, f.status, f.score, f.min_age, f.strict_ok, f.evidence, f.checks, f.cost_usd, f.created_at,
            t.name AS topic, r.generator_model, r.judge_model, r.pipeline_version, f.run_id
     FROM facts f JOIN topics t ON t.id = f.topic_id LEFT JOIN runs r ON r.id = f.run_id WHERE f.id = $1`,
    [id],
  );
  if (!fact) return null;
  const pulls = await db.query('SELECT reason, pulled_at FROM pull_log WHERE fact_id = $1 ORDER BY id', [id]);
  return { ...fact, id: String(fact.id), pulls };
}

/** Takes a fact out of every future fetch and records why, both or neither. */
export async function pull(db, id, reason) {
  return db.tx(async (t) => {
    const [fact] = await t.query(`UPDATE facts SET status = 'pulled' WHERE id = $1 AND status = 'live' RETURNING id`, [id]);
    if (fact) {
      await t.query('INSERT INTO pull_log (fact_id, reason) VALUES ($1,$2)', [id, reason]);
      return 'pulled';
    }
    const [exists] = await t.query('SELECT 1 FROM facts WHERE id = $1', [id]);
    return exists ? 'already_pulled' : 'not_found';
  });
}
