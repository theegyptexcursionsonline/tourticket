const UNITS: Array<[name: string, seconds: number]> = [['day', 86_400], ['hour', 3_600], ['minute', 60]];

/** How long ago something happened, in words: "Just now", "5 minutes ago", and the day itself after a week. */
export function timeSince(moment: string | Date, now: Date = new Date()): string {
  const then = new Date(moment);
  const seconds = Math.floor((now.getTime() - then.getTime()) / 1000);
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 60) return 'Just now';
  if (seconds >= 7 * 86_400) {
    return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' });
  }
  const [name, size] = UNITS.find(([, unit]) => seconds >= unit)!;
  const count = Math.floor(seconds / size);
  return `${count} ${name}${count === 1 ? '' : 's'} ago`;
}
