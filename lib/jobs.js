import { NotConfigured, SpendCapReached } from './llm.js';
import { runPipeline } from './pipeline.js';

/** Works through queued topics. Several servers can run this at once without sharing a job. */
export async function processJobs(db, { max = 3, run = runPipeline } = {}) {
  for (let i = 0; i < max; i++) {
    const [job] = await db.query(
      `UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = now()
       WHERE query = (
         SELECT query FROM jobs
         WHERE status = 'queued' OR (status = 'running' AND updated_at < now() - interval '10 minutes')
         ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING query`,
    );
    if (!job) return;
    let status = 'done';
    let detail;
    let refund = 0;
    try {
      const r = await run(db, { query: job.query });
      detail = `${r.status}: ${r.kept.length} facts`;
    } catch (e) {
      status = 'failed';
      // The topic is not at fault, so this does not use up one of its tries.
      if (e instanceof NotConfigured || e instanceof SpendCapReached) refund = 1;
      detail = String(e.message).slice(0, 300);
    }
    await db.query('UPDATE jobs SET status = $2, detail = $3, attempts = attempts - $4, updated_at = now() WHERE query = $1', [job.query, status, detail, refund]);
  }
}
