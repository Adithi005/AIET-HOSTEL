/**
 * One-shot idempotent migration: imports existing backend/data/db.json into PostgreSQL.
 * Usage:
 *   DATABASE_URL=postgresql://user:pass@localhost:5432/aietnest npm --prefix backend run db:migrate
 */
const fs = require('fs');
const path = require('path');
const { isPostgresConfigured, initPostgres, withTransaction, writeSnapshot, closePool } = require('./postgres');

const DB_FILE = path.join(__dirname, 'data', 'db.json');

(async () => {
  if (!isPostgresConfigured()) {
    console.error('❌ DATABASE_URL (or PGHOST) is not set. Copy backend/.env.example to backend/.env and configure PostgreSQL first.');
    process.exit(1);
  }

  if (!fs.existsSync(DB_FILE)) {
    console.log('No backend/data/db.json found — initializing empty schema with seed data.');
    await initPostgres(null);
    await closePool();
    return;
  }

  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  const data = parsed && parsed.schemaVersion === 2 && parsed.data ? parsed.data : parsed;

  await initPostgres(null);
  await withTransaction(async (client) => {
    await writeSnapshot(client, data);
  });

  console.log('✅ Successfully migrated backend/data/db.json into PostgreSQL (ACID transaction committed).');
  await closePool();
})().catch(async (err) => {
  console.error('❌ Migration failed (rolled back):', err.message);
  await closePool();
  process.exit(1);
});
