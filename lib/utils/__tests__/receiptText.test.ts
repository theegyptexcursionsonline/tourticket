/** @jest-environment node */
import { PDFDocument } from 'pdf-lib';
import { generateReceiptPdf } from '@/lib/utils/generateReceiptPdf';
import { createReceiptText } from '@/lib/utils/receiptText';
import { parseMoneyText } from '@/lib/utils/parseMoneyText';

const receipt = (name: string, extra: object = {}) => generateReceiptPdf({
  orderId: 'EEO-GRP-WEB-20261230-1806F2FD',
  customer: { name, email: 'guest@example.test', phone: '+20 100' },
  orderedItems: [{ title: 'Giza day', quantity: 2, price: 10 }],
  pricing: { total: 21.6, currency: 'USD', symbol: '$' },
  booking: { date: '2026-12-30', time: '08:00' },
  ...extra,
});

describe('a receipt is made whatever the guest is called', () => {
  it.each([['Arabic', 'ضيف تجريبي'], ['Polish', 'Łukasz Żółć'], ['Russian', 'Иван'], ['Chinese', '张伟'], ['emoji', 'Mona 🌴'], ['line break', 'Mona\nHassan'], ['nothing', '']])('%s', async (_kind, name) => {
    const pdf = await PDFDocument.load(await receipt(name));
    expect(pdf.getPageCount()).toBe(1);
  }, 60_000);

  it('shows an amount in another currency', async () => {
    const pdf = await receipt('Mona', { pricing: { total: 10, displayCurrency: 'PLN', displaySymbol: 'zł', displayTotal: 40 } });
    expect(pdf.length).toBeGreaterThan(1000);
  }, 60_000);

  it('grows with the order instead of running into the footer', async () => {
    const items = Array.from({ length: 8 }, (_, k) => ({ title: `Tour ${k}`, quantity: 1, price: 10 }));
    const height = async (orderedItems: object[]) => (await PDFDocument.load(await receipt('Mona', { orderedItems }))).getPage(0).getHeight();
    expect(await height(items) - await height(items.slice(0, 1))).toBe(7 * 55);
  }, 60_000);

  it('keeps every letter it can draw and drops only those no font has', async () => {
    const text = await createReceiptText(await PDFDocument.create(), ['Łukasz 张']);
    expect(text.clean('Łukasz 张')).toBe('Łukasz');
    expect(text.clean('José')).toBe('José');
  }, 60_000);
});

it.each([['$1,234.50', 1234.5], ['1.234,50 €', 1234.5], ['12,5', 12.5], ['1,234', 1234], ['1,234,567', 1234567], ['97.20', 97.2], ['-5.00', -5], ['free', undefined]])('reads %s', (text, amount) => {
  expect(parseMoneyText(text)).toBe(amount);
});
