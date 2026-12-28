import { useEffect, useState } from 'react';
import type { OnSale } from '@/lib/search/onSale';

/**
 * What is on the site now, read when the search box opens. Null until it is known, also when it
 * cannot be read: a result that may lead to "not found" is not offered.
 */
export function useOnSale(open: boolean): OnSale | null {
  const [known, setKnown] = useState<OnSale | null>(null);
  useEffect(() => {
    if (!open) return;
    let left = false;
    const read = async () => {
      try {
        const response = await fetch('/api/search/on-sale');
        const answer = response.ok ? await response.json() as OnSale : null;
        if (!left && answer?.trips && Array.isArray(answer.articles)) setKnown(answer);
      } catch (error) {
        console.warn('What is on sale could not be read:', error);
      }
    };
    void read();
    return () => { left = true; };
  }, [open]);
  return known;
}
