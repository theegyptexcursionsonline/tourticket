import { useEffect, useState } from 'react';
import type { OnSale } from '@/lib/search/onSale';

/**
 * What is on the site now, read when the search box opens. Null until it is known, also when it
 * cannot be read: a result that may lead to "not found" is not offered.
 */
export function useOnSale(open: boolean): { onSale: OnSale | null; failed: boolean } {
  const [onSale, setKnown] = useState<OnSale | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    let left = false;
    const read = async () => {
      try {
        const response = await fetch('/api/search/on-sale');
        const answer = response.ok ? await response.json() as OnSale : null;
        if (!answer?.trips || !Array.isArray(answer.articles)) throw new Error(`HTTP ${response.status}`);
        if (!left) { setKnown(answer); setFailed(false); }
      } catch (error) {
        console.warn('What is on sale could not be read:', error);
        if (!left) setFailed(true);
      }
    };
    void read();
    return () => { left = true; };
  }, [open]);
  return { onSale, failed };
}
