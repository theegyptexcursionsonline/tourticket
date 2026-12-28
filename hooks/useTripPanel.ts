import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from '@/i18n/routing';
import { tourContentPath } from '@/lib/content/contentUrl';

type CardTrip = Parameters<typeof tourContentPath>[0] & { _id: string };

/**
 * The booking panel of a list page. The page carries the cards only; the options, extras and days
 * of a trip are read when its button is pressed, and already when the pointer reaches it.
 * If they cannot be read the guest goes to the trip's own page, never to a half-filled panel.
 */
export function useTripPanel<T extends CardTrip>(locale: string) {
  const router = useRouter();
  const [trip, setTrip] = useState<T | null>(null);
  const [isOpen, setOpen] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const reads = useRef(new Map<string, Promise<T>>());
  const wanted = useRef<string | null>(null);
  useEffect(() => () => { wanted.current = null; }, []);

  const read = useCallback((id: string) => {
    const known = reads.current.get(id);
    if (known) return known;
    const started = fetch(`/api/tours/${id}/panel?locale=${locale}`, { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error(`The trip could not be read (${response.status})`);
      return await response.json() as T;
    });
    reads.current.set(id, started);
    started.catch(() => reads.current.delete(id));
    return started;
  }, [locale]);

  const prepare = useCallback((card: T) => { void read(card._id).catch(() => undefined); }, [read]);

  const open = useCallback(async (card: T) => {
    wanted.current = card._id;
    setOpeningId(card._id);
    try {
      const full = await read(card._id);
      // Another trip was pressed meanwhile, or the page was left.
      if (wanted.current !== card._id) return;
      setTrip(full);
      setOpen(true);
    } catch {
      if (wanted.current === card._id) router.push(tourContentPath(card));
    } finally {
      if (wanted.current === card._id) setOpeningId(null);
    }
  }, [read, router]);

  const close = useCallback(() => {
    wanted.current = null;
    setOpen(false);
    setTimeout(() => { if (wanted.current === null) setTrip(null); }, 300);
  }, []);

  return { trip, isOpen, openingId, prepare, open, close };
}
