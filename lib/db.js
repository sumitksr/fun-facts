import { mkdirSync } from 'node:fs';
import { SCHEMA } from './schema.js';

/** Embedded Postgres. Pass no directory for a throwaway in-memory database. */
export async function openEmbedded(dir) {
  const [{ PGlite }, { vector }, { pg_trgm }, { fuzzystrmatch }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('@electric-sql/pglite-pgvector'),
    import('@electric-sql/pglite/contrib/pg_trgm'),
    import('@electric-sql/pglite/contrib/fuzzystrmatch'),
  ]);
  if (dir) mkdirSync(dir, { recursive: true });
  const lite = await PGlite.create({ dataDir: dir, extensions: { vector, pg_trgm, fuzzystrmatch } });
  await lite.exec(SCHEMA);
  const wrap = (c) => ({ query: async (sql, params) => (await c.query(sql, params)).rows });
  return { ...wrap(lite), tx: (fn) => lite.transaction((t) => fn(wrap(t))), close: () => lite.close() };
}

export async function openServer(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  const wrap = (c) => ({ query: async (sql, params) => (await c.query(sql, params)).rows });
  // The lock stops two starting servers from creating the schema at once. It ends with the
  // transaction, so it also works through a connection pooler.
  const setup = await pool.connect();
  try {
    await setup.query('BEGIN');
    await setup.query('SELECT pg_advisory_xact_lock(727401)');
    await setup.query(SCHEMA);
    await setup.query('COMMIT');
  } catch (e) {
    await setup.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    setup.release();
  }
  return {
    ...wrap(pool),
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const out = await fn(wrap(c));
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    close: () => pool.end(),
  };
}

// Kept on globalThis so Next.js hot reloads do not open the database twice.
export function getDb() {
  globalThis.__factsDb ??= (process.env.DATABASE_URL
    ? openServer(process.env.DATABASE_URL)
    : openEmbedded('./data/pg')
  ).catch((e) => {
    globalThis.__factsDb = undefined;
    throw e;
  });
  return globalThis.__factsDb;
}
