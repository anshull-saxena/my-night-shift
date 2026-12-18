export function totalCents(items, discountCents = 0) {
  if (!Array.isArray(items) || !items.every(n => Number.isSafeInteger(n) && n >= 0) || !Number.isSafeInteger(discountCents) || discountCents < 0) throw new TypeError('invalid cents');
  const grossCents = items.reduce((sum, n) => sum + n, 0);
  if (!Number.isSafeInteger(grossCents) || discountCents > grossCents) throw new TypeError('discount exceeds gross');
  return { grossCents, discountCents, netCents: grossCents - discountCents };
}
