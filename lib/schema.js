import { EMBED_DIMS } from './config.js';

export const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;

CREATE TABLE IF NOT EXISTS topics (
  id           BIGSERIAL PRIMARY KEY,
  source_key   TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  popularity   INT NOT NULL DEFAULT 0,
  next_slot    INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aliases (
  alias    TEXT NOT NULL,
  topic_id BIGINT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  PRIMARY KEY (alias, topic_id)
);
CREATE INDEX IF NOT EXISTS aliases_trgm ON aliases USING gin (alias gin_trgm_ops);

CREATE TABLE IF NOT EXISTS runs (
  id               UUID PRIMARY KEY,
  topic_id         BIGINT REFERENCES topics(id),
  query            TEXT NOT NULL,
  mode             TEXT NOT NULL,
  status           TEXT NOT NULL,
  pipeline_version TEXT NOT NULL,
  generator_model  TEXT NOT NULL,
  judge_model      TEXT NOT NULL,
  result           JSONB,
  cost_usd         DOUBLE PRECISION NOT NULL DEFAULT 0,
  ms               INT NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS runs_topic ON runs (topic_id, created_at DESC);

CREATE TABLE IF NOT EXISTS llm_calls (
  id         BIGSERIAL PRIMARY KEY,
  run_id     UUID,
  purpose    TEXT NOT NULL,
  model      TEXT NOT NULL,
  input_tokens     INT NOT NULL,
  cached_tokens    INT NOT NULL,
  output_tokens    INT NOT NULL,
  reasoning_tokens INT NOT NULL,
  cost_usd   DOUBLE PRECISION NOT NULL,
  ms         INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS llm_calls_day ON llm_calls (created_at);

-- slot is a permanent per-topic number, so reader history stays small.
CREATE TABLE IF NOT EXISTS facts (
  id         BIGSERIAL PRIMARY KEY,
  topic_id   BIGINT NOT NULL REFERENCES topics(id),
  slot       INT NOT NULL,
  text       TEXT NOT NULL,
  norm_text  TEXT NOT NULL UNIQUE,
  score      REAL NOT NULL,
  min_age    INT NOT NULL,
  strict_ok  BOOLEAN NOT NULL,
  status     TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live','pulled')),
  evidence   JSONB NOT NULL,
  checks     JSONB NOT NULL,
  run_id     UUID NOT NULL,
  cost_usd   DOUBLE PRECISION NOT NULL,
  embedding  vector(${EMBED_DIMS}) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (topic_id, slot)
);
CREATE INDEX IF NOT EXISTS facts_best ON facts (topic_id, score DESC, id) WHERE status = 'live';
CREATE INDEX IF NOT EXISTS facts_vec ON facts USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS reader_seen (
  reader_id TEXT NOT NULL,
  topic_id  BIGINT NOT NULL REFERENCES topics(id),
  slots     INT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (reader_id, topic_id)
);

CREATE TABLE IF NOT EXISTS pull_log (
  id        BIGSERIAL PRIMARY KEY,
  fact_id   BIGINT NOT NULL REFERENCES facts(id),
  reason    TEXT NOT NULL,
  pulled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jobs (
  query      TEXT PRIMARY KEY,
  status     TEXT NOT NULL DEFAULT 'queued',
  detail     TEXT,
  attempts   INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One round trip per fetch. The row lock makes simultaneous requests from the
-- same reader wait for each other, so neither can return the other's fact.
CREATE OR REPLACE FUNCTION fetch_facts(p_reader TEXT, p_topic BIGINT, p_age INT, p_strict BOOLEAN, p_limit INT)
RETURNS TABLE (id BIGINT, text TEXT, score REAL, min_age INT, strict_ok BOOLEAN) AS $$
DECLARE
  v_seen INT[];
  v_ids  BIGINT[];
  v_new  INT[];
BEGIN
  INSERT INTO reader_seen (reader_id, topic_id) VALUES (p_reader, p_topic) ON CONFLICT DO NOTHING;
  SELECT r.slots INTO v_seen FROM reader_seen r
    WHERE r.reader_id = p_reader AND r.topic_id = p_topic FOR UPDATE;
  SELECT array_agg(x.id), array_agg(x.slot) INTO v_ids, v_new FROM (
    SELECT f.id, f.slot FROM facts f
    WHERE f.topic_id = p_topic AND f.status = 'live' AND f.min_age <= p_age
      AND (NOT p_strict OR f.strict_ok) AND NOT (f.slot = ANY (v_seen))
    ORDER BY f.score DESC, f.id LIMIT p_limit
  ) x;
  IF v_ids IS NULL THEN RETURN; END IF;
  UPDATE reader_seen r SET slots = r.slots || v_new WHERE r.reader_id = p_reader AND r.topic_id = p_topic;
  RETURN QUERY SELECT f.id, f.text, f.score, f.min_age, f.strict_ok
    FROM facts f WHERE f.id = ANY (v_ids) ORDER BY f.score DESC, f.id;
END $$ LANGUAGE plpgsql;
`;
