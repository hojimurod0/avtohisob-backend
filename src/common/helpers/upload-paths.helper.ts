import { join, relative, resolve, isAbsolute } from 'path';

/** Maxfiy rasmlar (pasport, mashina rasmlari) saqlanadigan papka — faqat API orqali, token bilan beriladi. */
export function privateUploadDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env.UPLOAD_DIR || join('storage', 'passports'));
}

/** `child` papkasi `parent` ning o'zi yoki ichidami. */
export function isPathInside(child: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Ochiq `/uploads/` papkasi maxfiy rasmlar papkasi bilan ustma-ust tushmasligi kerak:
 * aks holda pasport rasmlari tokensiz, to'g'ridan-to'g'ri havola bilan ochilib qoladi.
 */
export function overlapsPrivateUploads(
  publicDir: string,
  privateDir: string,
): boolean {
  return (
    isPathInside(privateDir, publicDir) || isPathInside(publicDir, privateDir)
  );
}
