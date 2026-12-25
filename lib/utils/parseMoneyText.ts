/**
 * Reads an amount as people write it: "$1,234.50", "1.234,50 €", "12,5".
 * The last separator is the decimal point unless exactly three digits follow a
 * lone comma ("1,234"). Turning every comma into a point made "1,234.50"
 * unreadable, and the receipt then showed a total of zero.
 */
export function parseMoneyText(value: string): number | undefined {
  const text = value.replace(/[^0-9.,-]/g, '');
  if (!/\d/.test(text)) return undefined;
  const decimalAt = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
  const digitsAfter = decimalAt < 0 ? 0 : text.length - decimalAt - 1;
  const separators = text.replace(/[^.,]/g, '');
  const onlyGrouping = decimalAt >= 0 && digitsAfter === 3
    && (separators === ',' || (separators.length > 1 && new Set(separators).size === 1));
  const whole = (decimalAt < 0 || onlyGrouping ? text : text.slice(0, decimalAt)).replace(/[.,]/g, '');
  const fraction = decimalAt < 0 || onlyGrouping ? '' : text.slice(decimalAt + 1);
  const parsed = Number(fraction ? `${whole || '0'}.${fraction}` : whole);
  return Number.isFinite(parsed) ? parsed : undefined;
}
