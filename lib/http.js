import { createHash, timingSafeEqual } from 'node:crypto';
import { NotConfigured, SpendCapReached } from './llm.js';

export const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });
export const bad = (message, status = 400) => json({ error: message }, status);

export function failure(e) {
  if (e instanceof NotConfigured) return bad('Generation is off: the server has no OpenAI key', 503);
  if (e instanceof SpendCapReached) return bad('Generation is paused: the daily spending cap was reached', 503);
  console.error(e);
  return bad('Something went wrong', 500);
}

/** Missing or empty means the default; anything that is not a whole number in range is an error. */
export function wholeNumber(value, fallback, min, max) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

const digest = (s) => createHash('sha256').update(s).digest();
export function isAdmin(request) {
  const token = process.env.ADMIN_TOKEN;
  const given = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
  return Boolean(token) && timingSafeEqual(digest(token), digest(given));
}

// Per process and by client-supplied address, so the daily spending cap is the real limit.
const hits = new Map();
export function allowed(request, max = 10, windowMs = 600_000) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const now = Date.now();
  if (hits.size > 10_000) hits.clear();
  const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  hits.set(ip, [...recent, now]);
  return true;
}
