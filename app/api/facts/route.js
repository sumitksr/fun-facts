import { after } from 'next/server';
import { fetchFacts } from '../../../lib/catalogue.js';
import { getDb } from '../../../lib/db.js';
import { bad, failure, json, wholeNumber } from '../../../lib/http.js';
import { processJobs } from '../../../lib/jobs.js';

export const maxDuration = 120;

export async function GET(request) {
  const started = performance.now();
  const q = new URL(request.url).searchParams;
  const topic = (q.get('topic') || '').trim();
  const reader = q.get('reader') || '';
  const age = wholeNumber(q.get('age'), 12, 6, 12);
  const limit = wholeNumber(q.get('limit'), 3, 1, 10);
  const safety = q.get('safety') || 'standard';
  if (!topic || topic.length > 80) return bad('topic must be 1 to 80 characters');
  if (!/^[\w-]{1,64}$/.test(reader)) return bad('reader must be 1 to 64 letters, digits, "-" or "_"');
  if (age === null) return bad('age must be a whole number from 6 to 12');
  if (limit === null) return bad('limit must be a whole number from 1 to 10');
  if (!['standard', 'strict'].includes(safety)) return bad('safety must be "standard" or "strict"');
  try {
    const db = await getDb();
    const result = await fetchFacts(db, { topic, reader, age, safety, limit, topicId: q.get('topic_id') });
    // Runs after the response is sent, so the reader never waits for generation.
    if (result.queued) after(() => processJobs(db).catch(console.error));
    return json(result, 200, { 'server-timing': `total;dur=${(performance.now() - started).toFixed(2)}` });
  } catch (e) {
    return failure(e);
  }
}
