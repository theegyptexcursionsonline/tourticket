import { timeSince } from '@/lib/admin/timeSince';

const now = new Date('2026-12-28T12:00:00Z');
it.each([
  ['2026-12-28T11:59:30Z', 'Just now'],
  ['2026-12-28T11:59:00Z', '1 minute ago'],
  ['2026-12-28T11:01:00Z', '59 minutes ago'],
  ['2026-12-28T11:00:00Z', '1 hour ago'],
  ['2026-12-27T12:00:01Z', '23 hours ago'],
  ['2026-12-27T12:00:00Z', '1 day ago'],
  ['2026-12-21T12:00:01Z', '6 days ago'],
  ['2026-12-21T12:00:00Z', '21 Dec 2026'],
  ['2025-01-02T23:30:00Z', '3 Jan 2025'],
  // A clock that runs behind the server's.
  ['2026-12-28T12:00:20Z', 'Just now'],
  ['not a date', ''],
])('%s reads "%s"', (moment, words) => expect(timeSince(moment, now)).toBe(words));
