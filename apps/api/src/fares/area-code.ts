/**
 * The code of an area admins add with a new route (UAT feedback 4, item 7). Codes follow the existing
 * pattern (`kawasaki-city`) and must be unique; customers never see them. Pure, so area-code.spec.ts covers it.
 */

/** "Chiba (Makuhari)" → "chiba-makuhari"; accents dropped ("Ōta" → "ota"); "area" when nothing is left. */
export function areaCode(name: string): string {
  const code = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return code || 'area';
}

/** `base`, or `base-2`, `base-3`, … whichever isn't taken yet. */
export function uniqueCode(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
