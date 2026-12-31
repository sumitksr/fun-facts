import { audit } from '../../../../lib/catalogue.js';
import { getDb } from '../../../../lib/db.js';
import { bad, failure, json } from '../../../../lib/http.js';

export async function GET(_request, { params }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return bad('Not found', 404);
  try {
    const fact = await audit(await getDb(), id);
    return fact ? json(fact) : bad('Not found', 404);
  } catch (e) {
    return failure(e);
  }
}
