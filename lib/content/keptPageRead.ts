/**
 * A read for a page that is kept for half an hour (and made at build time).
 *
 * A failed read must stay a failure. Answered with "nothing found", it was stored as a good
 * page: an empty home page or "no destinations" for everyone until the next refresh. When it
 * throws, Next.js keeps the last good page, and a build stops instead of publishing.
 *
 * Only a build on purpose without a database (a developer's or the test build) gets `without`.
 * The hosting's own release build never does.
 */
export async function readForKeptPage<T>(what: string, read: () => Promise<T>, without: T): Promise<T> {
  if (!process.env.MONGODB_URI) {
    if (process.env.CONTEXT === 'production') {
      throw new Error(`Cannot read ${what}: MONGODB_URI is not set for this release.`);
    }
    console.warn(`⚠️ Skipping ${what} - MONGODB_URI not set`);
    return without;
  }
  try {
    return await read();
  } catch (error) {
    console.error(`Failed to read ${what}:`, error);
    throw error;
  }
}
