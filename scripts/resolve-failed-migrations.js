import 'dotenv/config';
import pg from 'pg';

const Client = pg.Client || pg.default?.Client;

async function cleanFailedMigrations() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.log('[MIGRATION_CLEANUP] DATABASE_URL is not defined, skipping.');
    return;
  }

  const client = new Client({ connectionString: databaseUrl });

  try {
    await client.connect();

    const tableCheck = await client.query(`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = '_prisma_migrations'
      );
    `);

    if (tableCheck.rows[0]?.exists) {
      const failed = await client.query(`
        SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NULL
      `);

      if (failed.rows.length > 0) {
        console.log(`[MIGRATION_CLEANUP] Found ${failed.rows.length} failed migration(s):`, failed.rows.map(r => r.migration_name));
        const res = await client.query(`
          DELETE FROM "_prisma_migrations" WHERE finished_at IS NULL
        `);
        console.log(`[MIGRATION_CLEANUP] Successfully cleaned up ${res.rowCount} failed migration record(s).`);
      } else {
        console.log('[MIGRATION_CLEANUP] No failed migrations found in _prisma_migrations.');
      }
    }
  } catch (err) {
    console.warn('[MIGRATION_CLEANUP] Notice during migration cleanup (non-fatal):', err.message);
  } finally {
    try {
      await client.end();
    } catch {
      // Ignore client close errors
    }
  }
}

cleanFailedMigrations().then(() => {
  process.exit(0);
});
