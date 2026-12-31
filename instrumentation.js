// Opens the database when the server starts, so the first reader does not wait for it.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getDb } = await import('./lib/db.js');
    await getDb();
  }
}
