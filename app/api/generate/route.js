import { getDb } from '../../../lib/db.js';
import { allowed, bad, failure, json } from '../../../lib/http.js';
import { runPipeline } from '../../../lib/pipeline.js';

export const maxDuration = 300;

export async function POST(request) {
  const body = await request.json().catch(() => null);
  const topic = typeof body?.topic === 'string' ? body.topic.trim() : '';
  if (!topic || topic.length > 80) return bad('topic must be 1 to 80 characters');
  if (!allowed(request)) return bad('Too many topics from this address. Try again in ten minutes.', 429);
  try {
    return json(await runPipeline(await getDb(), { query: topic, fresh: body.fresh === true }));
  } catch (e) {
    return failure(e);
  }
}
