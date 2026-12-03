/** TRUST_PROXY: son (hop soni), true/false yoki Express qabul qiladigan ro'yxat. Standart: 1 (bitta nginx). */
export function parseTrustProxy(raw: string | undefined): number | boolean | string {
  const v = (raw ?? '').trim();
  if (v === '') return 1;
  if (/^\d+$/.test(v)) return Number(v);
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
}
