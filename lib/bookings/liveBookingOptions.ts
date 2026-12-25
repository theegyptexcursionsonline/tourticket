export async function loadCurrentBookingOptions<T>(
  tourId: string,
  fallback: T[],
  fetcher: typeof fetch = fetch,
  /** Option names come back in this language; prices, times and keys are the same in all. */
  locale = 'en',
): Promise<T[]> {
  try {
    const response = await fetcher(`/api/tours/${tourId}/options${locale === 'en' ? '' : `?locale=${locale}`}`, { cache: 'no-store' });
    if (!response.ok) return fallback;

    const liveOptions: unknown = await response.json();
    return Array.isArray(liveOptions) && liveOptions.length > 0
      ? liveOptions as T[]
      : fallback;
  } catch {
    return fallback;
  }
}
