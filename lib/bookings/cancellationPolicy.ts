import { roundMoney } from '@/lib/checkout/cartTotals';
import { localDepartureToUtc } from '@/lib/revenue/departureSchedule';

export const CANCELLATION_POLICY_VERSION = 'eeo-cancellation-v1-provisional';
export const CANCELLATION_POLICY_SHORT = '100% refund 7+ days before departure; 50% refund 3–7 days before; no refund under 3 days.';
export const CANCELLATION_POLICY_SUMMARY = `Self-service cancellation closes 24 hours before departure. ${CANCELLATION_POLICY_SHORT}`;

/** The same sentence in the other languages of the site. The tiers live in calculateCancellationPolicy. */
const SUMMARY_IN: Record<string, string> = {
  ar: 'يغلق الإلغاء الذاتي قبل 24 ساعة من المغادرة. الاسترداد 100٪ قبل 7 أيام أو أكثر، و50٪ بين 3 و7 أيام، و0٪ قبل أقل من 3 أيام.',
  de: 'Die Selbstbedienungsstornierung endet 24 Stunden vor Abfahrt. Erstattung: 100 % ab 7 Tagen, 50 % bei 3-7 Tagen und 0 % unter 3 Tagen.',
  fr: 'L’annulation en libre-service ferme 24 heures avant le départ. Remboursement : 100 % à 7 jours ou plus, 50 % entre 3 et 7 jours, 0 % à moins de 3 jours.',
  es: 'La cancelación en línea cierra 24 horas antes de la salida. Reembolso: 100 % con 7 días o más, 50 % entre 3 y 7 días y 0 % con menos de 3 días.',
};

export function cancellationPolicySummary(locale: string): string {
  return SUMMARY_IN[locale] ?? CANCELLATION_POLICY_SUMMARY;
}

export function calculateCancellationPolicy(input: {
  dateString: string;
  time: string;
  totalPrice: number;
  now?: Date;
}) {
  const departure = new Date(localDepartureToUtc(input.dateString, input.time));
  const now = input.now || new Date();
  const millisecondsUntilDeparture = departure.getTime() - now.getTime();
  const hoursUntilDeparture = millisecondsUntilDeparture / 3_600_000;
  const refundPercentage = millisecondsUntilDeparture >= 7 * 86_400_000
    ? 100
    : millisecondsUntilDeparture >= 3 * 86_400_000
      ? 50
      : 0;
  return {
    policyVersion: CANCELLATION_POLICY_VERSION,
    departureAtUtc: departure.toISOString(),
    hoursUntilDeparture,
    refundPercentage,
    refundAmount: roundMoney(Math.max(0, Number(input.totalPrice || 0)) * refundPercentage / 100),
    customerCancellationAllowed: hoursUntilDeparture >= 24,
  };
}
