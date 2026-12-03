#!/usr/bin/env node
// AvtoHisob — dilerlarni (avtosalonlarni) boshqarish CLI'si. Faqat serverda, backend papkasidan:
//   npm run dealers -- help
// HTTP orqali super-admin API ataylab yo'q: bu buyruqlar faqat serverga SSH bilan kirgan egasi uchun.
import 'dotenv/config';
import { resolve, join } from 'node:path';
import pg from 'pg';
import { runCli } from './dealers/dealers-cli.mjs';
import { CliError } from './dealers/dealers-lib.mjs';

const databaseUrl = process.env.DATABASE_URL?.trim();
// Backend'dagi privateUploadDir() bilan bir xil: UPLOAD_DIR yoki storage/passports.
const uploadDir = resolve(process.env.UPLOAD_DIR || join('storage', 'passports'));

const argv = process.argv.slice(2);
const needsDb = argv.length > 0 && !['help', '--help'].includes(argv[0]);

let client = null;
try {
  if (needsDb) {
    if (!databaseUrl) throw new CliError('DATABASE_URL topilmadi (.env yoki muhit o\'zgaruvchisi)');
    client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
  }
  await runCli(argv, { db: client, uploadDir });
} catch (err) {
  if (err instanceof CliError) {
    console.error(`XATO: ${err.message}`);
    process.exitCode = 2;
  } else {
    console.error('XATO:', err?.message || err);
    process.exitCode = 1;
  }
} finally {
  if (client) await client.end().catch(() => {});
}
