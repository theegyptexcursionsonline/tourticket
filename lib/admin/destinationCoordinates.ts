type Position = { lat?: number | null; lng?: number | null };

/**
 * The position the staff form starts with. A missing one stays empty: it used
 * to be filled in with 0, 0, and the next save stored that as a real place.
 */
export function positionForForm(position: Position | null | undefined): { lat: number; lng: number } | undefined {
  const { lat, lng } = position ?? {};
  if (typeof lat !== 'number' || typeof lng !== 'number' || (lat === 0 && lng === 0)) return undefined;
  return { lat, lng };
}
