import { pull } from '../../../../../lib/catalogue.js';
import { getDb } from '../../../../../lib/db.js';
import { bad, failure, isAdmin, json } from '../../../../../lib/http.js';

export async function POST(request, { params }) {
  if (!process.env.ADMIN_TOKEN) return bad('Pulling facts is off: the server has no ADMIN_TOKEN', 503);
  if (!isAdmin(request)) return bad('Not allowed', 401);
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return bad('Not found', 404);
  const body = await request.json().catch(() => null);
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > 500) return bad('reason must be 1 to 500 characters');
  try {
    const status = await pull(await getDb(), id, reason);
    return status === 'not_found' ? bad('Not found', 404) : json({ id, status });
  } catch (e) {
    return failure(e);
  }
}
