// Usage: npm run topic -- [--dry] [--fresh] "octopus" "Mercury" > sample.jsonl
// Prints one JSON line per candidate, kept and rejected. A summary goes to stderr.
import { getDb } from '../lib/db.js';
import { runPipeline } from '../lib/pipeline.js';

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const topics = args.filter((a) => !a.startsWith('--'));
const unknown = flags.filter((f) => !['--dry', '--fresh'].includes(f));
if (!topics.length || unknown.length) {
  console.error(unknown.length ? `Unknown option: ${unknown[0]}` : 'Give at least one topic');
  process.exit(2);
}
const db = await getDb();
let cost = 0;
let kept = 0;
try {
  for (const query of topics) {
    const r = await runPipeline(db, { query, save: !flags.includes('--dry'), fresh: flags.includes('--fresh') });
    const shared = {
      query, topic: r.topic, run_id: r.run_id, generator_model: r.generator_model, judge_model: r.judge_model, run_cost_usd: r.cost_usd,
    };
    r.kept.forEach((f, i) => console.log(JSON.stringify({ ...shared, decision: 'kept', rank: i + 1, ...f })));
    r.rejected.forEach((f) => console.log(JSON.stringify({ ...shared, decision: 'rejected', ...f })));
    if (!r.replayed) cost += r.cost_usd;
    kept += r.kept.length;
    console.error(`${query} -> ${r.topic ?? 'no topic'}: ${r.status}${r.replayed ? ' (stored run)' : ''}, ${r.kept.length} kept, ${r.rejected.length} rejected, $${r.cost_usd.toFixed(5)}, ${r.ms} ms`);
  }
} catch (e) {
  console.error(`Stopped: ${e.message}`);
  process.exitCode = 1;
} finally {
  console.error(`New spend $${cost.toFixed(5)}, ${kept} facts kept`);
  await db.close();
}
