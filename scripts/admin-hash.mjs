#!/usr/bin/env node
// Admin panel paroli uchun bcrypt xesh: ADMIN_PASSWORD_HASH ga yoziladi.
//   npm run admin:hash                       — parolni so'raydi (stdin)
//   echo 'parol' | npm run admin:hash --silent
//   ADMIN_PASSWORD='parol' npm run admin:hash --silent
// Xeshda `$` belgilari bor: .env / shell'da BIR TIRNOQ ichida yozing: ADMIN_PASSWORD_HASH='$2b$10$...'
import bcrypt from 'bcrypt';
import { createInterface } from 'node:readline';

const MIN_LENGTH = 10;

async function readPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: process.stdin.isTTY });
  if (process.stdin.isTTY) process.stderr.write('Admin paroli: ');
  for await (const line of rl) {
    rl.close();
    return line;
  }
  return '';
}

const password = String(await readPassword()).replace(/\r?\n$/, '');
if (password.length < MIN_LENGTH) {
  process.stderr.write(`Parol kamida ${MIN_LENGTH} belgi bo'lishi kerak.\n`);
  process.exit(1);
}
const hash = await bcrypt.hash(password, 12);
process.stdout.write(`${hash}\n`);
process.stderr.write(`\n.env ga:  ADMIN_PASSWORD_HASH='${hash}'\n`);
