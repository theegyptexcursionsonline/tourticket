// lib/utils/generateReceiptPdf.ts - Shared Receipt PDF Generator
// This is the exact same logic used by /api/checkout/receipt
import { PDFDocument, StandardFonts, rgb, PDFPage, PDFFont } from 'pdf-lib';
import { Buffer } from 'buffer';
import { parseLocalDate } from '@/utils/date';
import { checkoutItemSubtotal, checkoutUnitCount } from '@/lib/checkout/cartTotals';
import { unitCountLabel } from '@/lib/bookings/unitPricing';
import * as QR from 'qrcode';
import { createReceiptText } from '@/lib/utils/receiptText';

// Helper functions
const hexToRgb = (hex: string) => {
  const r = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!r) return rgb(0, 0, 0);
  return rgb(parseInt(r[1], 16) / 255, parseInt(r[2], 16) / 255, parseInt(r[3], 16) / 255);
};

const toNumber = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const wrapText = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
  if (!text) return [];
  const words = text.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  words.forEach((word) => {
    const tentativeLine = currentLine ? `${currentLine} ${word}` : word;
    const tentativeWidth = font.widthOfTextAtSize(tentativeLine, size);

    if (tentativeWidth <= maxWidth || currentLine === '') {
      currentLine = tentativeLine;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  });

  if (currentLine) {
    lines.push(currentLine);
  }

  return lines;
};

/**
 * The receipt never re-derives money. It asks the one authority that priced
 * the order, so a per-couple/family/group booking is charged as whole units
 * here too — a receipt that multiplied the unit price by the adult count was
 * the exact defect this replaces.
 */
const calculateItemTotal = (item: ReceiptOrderedItem) => checkoutItemSubtotal({
  quantity: item.quantity,
  childQuantity: item.childQuantity,
  infantQuantity: item.infantQuantity,
  guestPrices: item.guestPrices?.adult !== undefined
    ? {
        adult: Number(item.guestPrices.adult),
        child: Number(item.guestPrices.child ?? Number(item.guestPrices.adult) / 2),
        infant: Number(item.guestPrices.infant ?? 0),
      }
    : undefined,
  selectedBookingOption: item.selectedBookingOption,
  unitPricing: item.unitPricing,
  price: item.price,
  discountPrice: item.discountPrice,
  addOnQuantityVersion: item.addOnQuantityVersion,
  selectedAddOns: item.selectedAddOns,
  selectedAddOnDetails: item.selectedAddOnDetails,
});

/** How the receipt words what was charged: whole units, or the guests entered. */
const participantSummary = (item: ReceiptOrderedItem) => {
  const guests = [
    (item.quantity ?? 0) > 0 ? `${item.quantity} Adult${(item.quantity ?? 0) > 1 ? 's' : ''}` : '',
    (item.childQuantity ?? 0) > 0 ? `${item.childQuantity} Child${(item.childQuantity ?? 0) > 1 ? 'ren' : ''}` : '',
    (item.infantQuantity ?? 0) > 0 ? `${item.infantQuantity} Infant${(item.infantQuantity ?? 0) > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(', ');
  const units = checkoutUnitCount({
    quantity: item.quantity,
    childQuantity: item.childQuantity,
    infantQuantity: item.infantQuantity,
    unitPricing: item.unitPricing,
  });
  if (units === 0 || !item.unitPricing) return guests;
  const unitPrice = Number(item.unitPricing.unitPrice);
  const label = unitCountLabel(item.selectedBookingOption?.type, units);
  return guests ? `${guests} - ${label} x ${unitPrice.toFixed(2)}` : `${label} x ${unitPrice.toFixed(2)}`;
};

// Draw dashed line helper
const drawDashedLine = (
  page: PDFPage,
  startX: number,
  startY: number,
  endX: number,
  dashLength: number,
  gapLength: number,
  color: ReturnType<typeof rgb>,
  thickness: number
) => {
  let currentX = startX;
  while (currentX < endX) {
    const dashEnd = Math.min(currentX + dashLength, endX);
    page.drawLine({
      start: { x: currentX, y: startY },
      end: { x: dashEnd, y: startY },
      thickness,
      color,
    });
    currentX = dashEnd + gapLength;
  }
};

// Types matching the checkout page payload format
export interface ReceiptOrderedItem {
  title?: string;
  quantity?: number;
  childQuantity?: number;
  infantQuantity?: number;
  guestPrices?: { adult?: number; child?: number; infant?: number };
  /** Set for per-couple/family/group bookings: one unit's price and the participants it covers (0 = whole booking). */
  unitPricing?: { unitSize: number; unitPrice: number } | null;
  price?: number;
  discountPrice?: number;
  totalPrice?: number;
  finalPrice?: number;
  addOnQuantityVersion?: number;
  selectedBookingOption?: {
    title?: string;
    price?: number;
    type?: string;
  };
  selectedAddOns?: Record<string, number>;
  selectedAddOnDetails?: Record<string, { price: number; perGuest?: boolean; quantity?: number }>;
}

export interface ReceiptPricing {
  subtotal?: number;
  serviceFee?: number;
  tax?: number;
  discount?: number;
  total?: number;
  currency?: string;
  symbol?: string;
  // Display currency equivalent (when different from charged currency)
  displayCurrency?: string;
  displaySymbol?: string;
  displayTotal?: number;
}

export interface ReceiptCustomer {
  name?: string;
  email?: string;
  phone?: string;
}

export interface ReceiptBooking {
  date?: string;
  time?: string;
  guests?: number;
  specialRequests?: string;
  // Tour info fallback
  tourTitle?: string;
}

export interface ReceiptPayload {
  orderId: string;
  customer?: ReceiptCustomer;
  orderedItems?: ReceiptOrderedItem[];
  pricing?: ReceiptPricing;
  booking?: ReceiptBooking;
  qrData?: string;
  notes?: string;
}

export async function generateReceiptPdf(payload: ReceiptPayload): Promise<Buffer> {
  const {
    orderId,
    customer = {},
    orderedItems = [],
    pricing = {},
    booking = {},
    qrData,
  } = payload;

  const currencySymbol = pricing?.symbol ?? '$';
  const currencyCode = pricing?.currency ?? 'USD';
  const rawTotal = round2(toNumber(pricing?.total ?? 0));
  const discount = round2(toNumber(pricing?.discount ?? 0));
  
  // If subtotal is missing/zero but total exists, calculate breakdown from total
  // Formula: total = subtotal + serviceFee(3%) + tax(5%) - discount
  // So: subtotal = (total + discount) / 1.08
  let subtotal = round2(toNumber(pricing?.subtotal ?? 0));
  let serviceFee = round2(toNumber(pricing?.serviceFee ?? 0));
  let tax = round2(toNumber(pricing?.tax ?? 0));
  
  if (subtotal === 0 && rawTotal > 0) {
    // Recalculate from total
    subtotal = round2((rawTotal + discount) / 1.08);
    serviceFee = round2(subtotal * 0.03);
    tax = round2(subtotal * 0.05);
  }
  
  const total = rawTotal;
  
  // Display currency (when different from charged currency)
  const hasDisplayCurrency = pricing?.displayCurrency && pricing.displayCurrency !== currencyCode;
  const displaySymbol = pricing?.displaySymbol ?? '';
  const displayTotal = round2(toNumber(pricing?.displayTotal ?? 0));

  // Parse booking date
  const bookingDateStr = booking?.date || new Date().toISOString().split('T')[0];
  const bookingDate = parseLocalDate(bookingDateStr) || new Date();
  const dayOfWeek = bookingDate.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  const dayNum = bookingDate.getDate().toString();
  const month = bookingDate.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();

  // Create PDF - ticket size (wider format)
  const pdfDoc = await PDFDocument.create();
  const pageWidth = 595;
  const margin = 40;

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const displaySign = hasDisplayCurrency ? 'approx.' : '';
  // Names, titles and currency signs can hold letters the built-in fonts lack.
  const text = await createReceiptText(pdfDoc, [
    orderId, booking?.time, booking?.tourTitle, customer?.name, customer?.email, customer?.phone,
    currencySymbol, displaySymbol,
    ...orderedItems.flatMap((item) => [item.title, item.selectedBookingOption?.title]),
  ]);

  const firstItem = orderedItems[0];
  const tourTitle = orderedItems.length === 0
    ? (booking?.tourTitle || 'Tour Booking') // Fallback when no items
    : orderedItems.length === 1
      ? firstItem?.title || booking?.tourTitle || 'Tour Booking'
      : `${orderedItems.length} Tours Booked`;
  const dateBadgeWidth = 70;
  const titleMaxWidth = pageWidth - margin * 2 - dateBadgeWidth - 30;
  const titleLines = wrapText(text.clean(tourTitle), text.fontFor(tourTitle, boldFont), 18, titleMaxWidth);
  // One option names one tour; with several tours it would describe only the first.
  const subtitle = orderedItems.length === 1 ? firstItem?.selectedBookingOption?.title : undefined;
  const subtitleLines = subtitle ? wrapText(text.clean(subtitle), text.fontFor(subtitle, font), 11, titleMaxWidth) : [];

  // The page grows with the order, so a long basket never runs into the footer.
  const pageHeight = 900
    + Math.max(0, titleLines.length - 2) * 22
    + Math.max(0, subtitleLines.length - 1) * 16
    + Math.max(0, orderedItems.length - 1) * 55
    + (discount > 0 ? 16 : 0)
    + (hasDisplayCurrency ? 22 : 0);
  const page = pdfDoc.addPage([pageWidth, pageHeight]);

  // Colors
  const colors = {
    black: hexToRgb('#0f172a'),
    darkGray: hexToRgb('#334155'),
    gray: hexToRgb('#64748b'),
    lightGray: hexToRgb('#94a3b8'),
    veryLightGray: hexToRgb('#f1f5f9'),
    white: rgb(1, 1, 1),
    rose: hexToRgb('#e11d48'),
    orange: hexToRgb('#ea580c'),
    amber: hexToRgb('#d97706'),
    emerald: hexToRgb('#059669'),
    emeraldLight: hexToRgb('#d1fae5'),
  };

  let y = pageHeight - margin;

  // TOP GRADIENT BAR
  const barHeight = 8;
  const barWidth = pageWidth - margin * 2;
  const sectionWidth = barWidth / 3;

  page.drawRectangle({ x: margin, y: y - barHeight, width: sectionWidth, height: barHeight, color: colors.rose });
  page.drawRectangle({ x: margin + sectionWidth, y: y - barHeight, width: sectionWidth, height: barHeight, color: colors.orange });
  page.drawRectangle({ x: margin + sectionWidth * 2, y: y - barHeight, width: sectionWidth, height: barHeight, color: colors.amber });

  y -= barHeight + 25;

  // HEADER SECTION - Status badges
  page.drawRectangle({ x: margin, y: y - 14, width: 70, height: 18, color: colors.emeraldLight });
  page.drawText('CONFIRMED', { x: margin + 8, y: y - 10, font: boldFont, size: 8, color: colors.emerald });

  page.drawRectangle({ x: margin + 78, y: y - 14, width: 55, height: 18, color: colors.veryLightGray });
  page.drawText('E-TICKET', { x: margin + 86, y: y - 10, font: boldFont, size: 8, color: colors.gray });

  y -= 35;

  // Tour title and subtitle
  const textBlockTopY = y;

  titleLines.forEach((line) => {
    text.draw(page, line, { x: margin, y, font: boldFont, size: 18, color: colors.black });
    y -= 22;
  });

  subtitleLines.forEach((line) => {
    text.draw(page, line, { x: margin, y, font, size: 11, color: colors.gray });
    y -= 16;
  });

  // Date badge (right side)
  const dateBadgeHeight = 75;
  const dateBadgeX = pageWidth - margin - dateBadgeWidth;
  const dateBadgeY = textBlockTopY - 48;

  page.drawRectangle({
    x: dateBadgeX, y: dateBadgeY, width: dateBadgeWidth, height: dateBadgeHeight,
    color: colors.white, borderColor: colors.veryLightGray, borderWidth: 1,
  });

  const dowWidth = boldFont.widthOfTextAtSize(dayOfWeek, 9);
  page.drawText(dayOfWeek, { x: dateBadgeX + (dateBadgeWidth - dowWidth) / 2, y: dateBadgeY + dateBadgeHeight - 18, font: boldFont, size: 9, color: colors.rose });

  const dayWidth = boldFont.widthOfTextAtSize(dayNum, 28);
  page.drawText(dayNum, { x: dateBadgeX + (dateBadgeWidth - dayWidth) / 2, y: dateBadgeY + dateBadgeHeight - 48, font: boldFont, size: 28, color: colors.black });

  const monthWidth = boldFont.widthOfTextAtSize(month, 10);
  page.drawText(month, { x: dateBadgeX + (dateBadgeWidth - monthWidth) / 2, y: dateBadgeY + 12, font: boldFont, size: 10, color: colors.gray });

  y = Math.min(y, dateBadgeY) - 30;

  // PERFORATED DIVIDER
  page.drawCircle({ x: margin - 10, y: y, size: 15, color: colors.veryLightGray });
  page.drawCircle({ x: pageWidth - margin + 10, y: y, size: 15, color: colors.veryLightGray });
  drawDashedLine(page, margin + 10, y, pageWidth - margin - 10, 6, 4, colors.lightGray, 1);
  y -= 30;

  // BOOKING INFO GRID
  const gridY = y;
  const gridWidth = pageWidth - margin * 2;
  // A booking number is far longer than a guest count: share the row by need.
  const timeX = margin + gridWidth * 0.44;
  const guestsX = margin + gridWidth * 0.72;
  const statusX = margin + gridWidth * 0.86;
  const gridGap = 12;

  page.drawText('BOOKING ID', { x: margin, y: gridY, font: boldFont, size: 8, color: colors.lightGray });
  text.draw(page, orderId || '-', { x: margin, y: gridY - 14, font: boldFont, size: 11, color: colors.black, maxWidth: timeX - margin - gridGap });

  page.drawText('TIME', { x: timeX, y: gridY, font: boldFont, size: 8, color: colors.lightGray });
  text.draw(page, booking?.time || 'Flexible', { x: timeX, y: gridY - 14, font: boldFont, size: 11, color: colors.black, maxWidth: guestsX - timeX - gridGap });

  // Calculate total guests with fallback to booking.guests if orderedItems is empty
  let totalGuests = orderedItems.reduce((sum: number, item) => {
    return sum + (item.quantity || 0) + (item.childQuantity || 0) + (item.infantQuantity || 0);
  }, 0);
  // Fallback: if no guests from items, try booking.guests
  if (totalGuests === 0 && booking?.guests) {
    totalGuests = toNumber(booking.guests);
  }
  // Final fallback: at least 1 guest
  if (totalGuests === 0) {
    totalGuests = 1;
  }
  page.drawText('GUESTS', { x: guestsX, y: gridY, font: boldFont, size: 8, color: colors.lightGray });
  page.drawText(`${totalGuests} Total`, { x: guestsX, y: gridY - 14, font: boldFont, size: 11, color: colors.black });

  page.drawText('STATUS', { x: statusX, y: gridY, font: boldFont, size: 8, color: colors.lightGray });
  page.drawText('Confirmed', { x: statusX, y: gridY - 14, font: boldFont, size: 11, color: colors.emerald });

  y -= 50;

  // LARGE QR CODE SECTION
  const qrSectionY = y;
  const qrSize = 140;
  const qrX = (pageWidth - qrSize) / 2;

  page.drawRectangle({
    x: margin, y: qrSectionY - qrSize - 40,
    width: pageWidth - margin * 2, height: qrSize + 60, color: colors.black,
  });

  const scanTitle = 'SCAN FOR BOOKING DETAILS';
  const scanTitleWidth = boldFont.widthOfTextAtSize(scanTitle, 10);
  page.drawText(scanTitle, { x: (pageWidth - scanTitleWidth) / 2, y: qrSectionY - 18, font: boldFont, size: 10, color: colors.lightGray });

  // Generate and embed QR code
  if (qrData && QR) {
    try {
      const pngBuffer = await QR.toBuffer(String(qrData), {
        type: 'png',
        width: 400,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' }
      });
      const qrPngBuffer = Buffer.from(pngBuffer);
      const qrImage = await pdfDoc.embedPng(qrPngBuffer);
      page.drawImage(qrImage, { x: qrX, y: qrSectionY - qrSize - 28, width: qrSize, height: qrSize });
    } catch {
      page.drawRectangle({ x: qrX, y: qrSectionY - qrSize - 28, width: qrSize, height: qrSize, color: colors.white });
      page.drawText('QR Code', { x: qrX + 40, y: qrSectionY - qrSize / 2 - 28, font: font, size: 12, color: colors.gray });
    }
  } else {
    page.drawRectangle({ x: qrX, y: qrSectionY - qrSize - 28, width: qrSize, height: qrSize, color: colors.white });
  }

  y = qrSectionY - qrSize - 70;

  // GUEST INFORMATION
  y -= 15;
  page.drawRectangle({ x: margin, y: y - 82, width: pageWidth - margin * 2, height: 97, color: colors.veryLightGray });
  page.drawText('GUEST INFORMATION', { x: margin + 15, y: y - 5, font: boldFont, size: 9, color: colors.lightGray });

  const guestInfoY = y - 28;
  const halfWidth = (pageWidth - margin * 2) / 2;

  page.drawText('Name', { x: margin + 15, y: guestInfoY, font: font, size: 8, color: colors.lightGray });
  text.draw(page, text.clean(customer?.name) || 'Guest', { x: margin + 15, y: guestInfoY - 12, font: boldFont, size: 10, color: colors.black, maxWidth: halfWidth - 30 });

  page.drawText('Email', { x: margin + halfWidth, y: guestInfoY, font: font, size: 8, color: colors.lightGray });
  text.draw(page, customer?.email || '-', { x: margin + halfWidth, y: guestInfoY - 12, font: boldFont, size: 10, color: colors.black, maxWidth: halfWidth - 15 });

  if (customer?.phone) {
    page.drawText('Phone', { x: margin + 15, y: guestInfoY - 30, font: font, size: 8, color: colors.lightGray });
    text.draw(page, customer.phone, { x: margin + 15, y: guestInfoY - 42, font: boldFont, size: 10, color: colors.black });
  }

  y -= 112;

  // ORDER SUMMARY
  y -= 10;
  page.drawText('ORDER SUMMARY', { x: margin, y: y, font: boldFont, size: 9, color: colors.lightGray });
  y -= 20;

  orderedItems.forEach((item) => {
    const itemTotal = item.totalPrice ?? item.finalPrice ?? calculateItemTotal(item);

    page.drawRectangle({
      x: margin, y: y - 35, width: pageWidth - margin * 2, height: 45,
      color: colors.white, borderColor: colors.veryLightGray, borderWidth: 1,
    });


    const participantText = participantSummary(item);

    text.draw(page, participantText, { x: margin + 12, y: y - 26, font: font, size: 9, color: colors.gray });

    const priceText = `${currencySymbol}${toNumber(itemTotal).toFixed(2)}`;
    const priceWidth = text.width(priceText, boldFont, 12);
    text.draw(page, priceText, { x: pageWidth - margin - priceWidth - 12, y: y - 18, font: boldFont, size: 12, color: colors.black });
    text.draw(page, item.title || 'Tour', { x: margin + 12, y: y - 12, font: boldFont, size: 10, color: colors.black, maxWidth: pageWidth - margin * 2 - priceWidth - 40, shrink: false });

    y -= 55;
  });

  // PRICING BREAKDOWN
  y -= 5;
  drawDashedLine(page, margin, y, pageWidth - margin, 4, 3, colors.lightGray, 1);
  y -= 20;

  const pricingX = pageWidth - margin - 150;

  page.drawText('Subtotal', { x: pricingX, y: y, font: font, size: 10, color: colors.gray });
  const subtotalText = `${currencySymbol}${subtotal.toFixed(2)}`;
  const subtotalWidth = text.width(subtotalText, font, 10);
  text.draw(page, subtotalText, { x: pageWidth - margin - subtotalWidth, y: y, font: font, size: 10, color: colors.gray });
  y -= 16;

  page.drawText('Service fee', { x: pricingX, y: y, font: font, size: 10, color: colors.gray });
  const serviceFeeText = `${currencySymbol}${serviceFee.toFixed(2)}`;
  const serviceFeeWidth = text.width(serviceFeeText, font, 10);
  text.draw(page, serviceFeeText, { x: pageWidth - margin - serviceFeeWidth, y: y, font: font, size: 10, color: colors.gray });
  y -= 16;

  page.drawText('Taxes & fees', { x: pricingX, y: y, font: font, size: 10, color: colors.gray });
  const taxText = `${currencySymbol}${tax.toFixed(2)}`;
  const taxWidth = text.width(taxText, font, 10);
  text.draw(page, taxText, { x: pageWidth - margin - taxWidth, y: y, font: font, size: 10, color: colors.gray });
  y -= 16;

  if (discount > 0) {
    page.drawText('Discount', { x: pricingX, y: y, font: font, size: 10, color: colors.emerald });
    const discountText = `-${currencySymbol}${discount.toFixed(2)}`;
    const discountWidth = text.width(discountText, font, 10);
    text.draw(page, discountText, { x: pageWidth - margin - discountWidth, y: y, font: font, size: 10, color: colors.emerald });
    y -= 16;
  }

  y -= 8;

  // Total box height depends on whether we show display currency equivalent
  const totalBoxHeight = hasDisplayCurrency ? 48 : 28;
  // Label, gap and amount side by side, however large the amount is.
  const totalText = `${currencySymbol}${total.toFixed(2)} ${currencyCode}`;
  const totalWidth = text.width(totalText, boldFont, 16);
  const totalLabelX = Math.min(pricingX, pageWidth - margin - 12 - totalWidth - 16 - boldFont.widthOfTextAtSize('Total Charged', 11));
  page.drawRectangle({ x: totalLabelX - 12, y: y - (totalBoxHeight - 20), width: pageWidth - margin - totalLabelX + 12, height: totalBoxHeight, color: colors.veryLightGray });
  
  page.drawText('Total Charged', { x: totalLabelX, y: y, font: boldFont, size: 11, color: colors.black });
  text.draw(page, totalText, { x: pageWidth - margin - 12 - totalWidth, y: y - 2, font: boldFont, size: 16, color: colors.black });

  // Show display currency equivalent if different from charged currency
  if (hasDisplayCurrency && displayTotal > 0) {
    y -= 22;
    const equivalentText = `${displaySign} ${displaySymbol}${displayTotal.toFixed(2)} ${pricing?.displayCurrency}`;
    const equivalentWidth = text.width(equivalentText, font, 10);
    page.drawText('In your currency', { x: totalLabelX, y: y, font: font, size: 9, color: colors.gray });
    text.draw(page, equivalentText, { x: pageWidth - margin - 12 - equivalentWidth, y: y, font: font, size: 10, color: colors.gray });
  }

  // BOTTOM GRADIENT BAR
  const bottomBarY = 30;
  page.drawRectangle({ x: margin, y: bottomBarY, width: sectionWidth, height: 6, color: colors.rose });
  page.drawRectangle({ x: margin + sectionWidth, y: bottomBarY, width: sectionWidth, height: 6, color: colors.orange });
  page.drawRectangle({ x: margin + sectionWidth * 2, y: bottomBarY, width: sectionWidth, height: 6, color: colors.amber });

  // FOOTER
  const footerText = 'Egypt Excursions Online  •  booking@egypt-excursionsonline.com  •  www.egypt-excursionsonline.com';
  const footerWidth = font.widthOfTextAtSize(footerText, 8);
  page.drawText(footerText, { x: (pageWidth - footerWidth) / 2, y: 15, font: font, size: 8, color: colors.lightGray });

  // Generate PDF
  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}
