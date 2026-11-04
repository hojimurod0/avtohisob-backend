// Zaxira ko'ruvchini (viewer) bitta oflayn HTML faylga yig'adi:
//   node scripts/backup/viewer/build.mjs  ->  scripts/backup/viewer/dist/backup-viewer.html
//
// OpenPGP.js (vendor/) va ilova kodi fayl ichiga joylanadi, internetdan hech narsa yuklanmaydi.
// Content-Security-Policy faqat shu fayldagi skriptlarning SHA-256 xeshlariga ruxsat beradi
// va tarmoqqa har qanday ulanishni (connect-src 'none') taqiqlaydi — ma'lumot qurilmadan chiqib ketolmaydi.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const OPENPGP_SHA256 = 'b938c1fa03259f47895a96498177c96ecb721adb2cb0eff9e99528a93d66ea2a'; // openpgp@6.1.0 dist/openpgp.min.js

const libBytes = readFileSync(join(dir, 'vendor', 'openpgp.min.js'));
const libHash = createHash('sha256').update(libBytes).digest('hex');
if (libHash !== OPENPGP_SHA256) {
  throw new Error(`vendor/openpgp.min.js xeshi mos kelmadi (${libHash}) — fayl o'zgartirilgan`);
}
const lib = libBytes.toString('utf8');
if (/<\/script/i.test(lib)) throw new Error("openpgp.min.js ichida </script> bor");

const template = readFileSync(join(dir, 'template.html'), 'utf8');
if (!template.includes('/*__OPENPGP__*/') || !template.includes('<!--CSP-->')) {
  throw new Error("template.html da /*__OPENPGP__*/ yoki <!--CSP--> belgisi yo'q");
}
const withLib = template.replace('/*__OPENPGP__*/', () => lib);

const scriptHashes = [...withLib.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(
  (m) => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`,
);
const csp = [
  "default-src 'none'",
  `script-src ${scriptHashes.join(' ')} 'wasm-unsafe-eval'`,
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const html = withLib.replace(
  '<!--CSP-->',
  () => `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
);

const outDir = join(dir, 'dist');
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, 'backup-viewer.html');
writeFileSync(outFile, html);
console.log(`Tayyor: ${outFile} (${(html.length / 1024).toFixed(0)} KB, ${scriptHashes.length} ta skript xeshi)`);
