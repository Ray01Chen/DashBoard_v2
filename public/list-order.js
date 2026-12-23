/** Lists follow the site's configured order (master data, API and config
 * sequence); source arrays are never mutated. */
export function sortByName(values, language, direction = 'asc', label = String) {
  const locale = { zh: 'zh-TW', th: 'th', en: 'en' }[language?.split('-')[0]] || 'en';
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  return [...values].sort(
    (a, b) => (direction === 'desc' ? -1 : 1) * collator.compare(label(a), label(b)),
  );
}
/** Items with an explicit position keep it; all others keep their sequence. */
export function listOrder(values) {
  const rank = (item) =>
    ['displayOrder', 'sequence', 'configOrder', 'order']
      .map((key) => item?.[key])
      .find(Number.isFinite) ?? Infinity;
  return [...values].sort((a, b) => rank(a) - rank(b) || 0);
}
/** Production units follow the master data line order; models keep their
 * configured order within a line. */
export function byProduction(values, masterLines = []) {
  const rank = new Map(masterLines.map((line, index) => [line, index]));
  return [...values].sort(
    (a, b) => (rank.get(a.line) ?? Infinity) - (rank.get(b.line) ?? Infinity) || 0,
  );
}
