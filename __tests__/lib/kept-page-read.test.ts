/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readForKeptPage } from '@/lib/content/keptPageRead';

const env = { ...process.env };
beforeEach(() => {
  process.env = { ...env, MONGODB_URI: 'mongodb://example.invalid/x' };
  delete process.env.CONTEXT;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { process.env = env; jest.restoreAllMocks(); });

describe('a page that is kept for half an hour', () => {
  it('shows a list that is really empty as empty', async () => {
    await expect(readForKeptPage('trips', async () => [] as string[], ['x'])).resolves.toEqual([]);
  });

  it('is not made from a failed read', async () => {
    await expect(readForKeptPage('trips', async () => { throw new Error('away'); }, [])).rejects.toThrow('away');
  });

  it('may be empty in a build that is meant to have no database, but never in a release build', async () => {
    delete process.env.MONGODB_URI;
    const read = jest.fn();
    await expect(readForKeptPage('trips', read, [])).resolves.toEqual([]);
    process.env.CONTEXT = 'production';
    await expect(readForKeptPage('trips', read, [])).rejects.toThrow('MONGODB_URI');
    expect(read).not.toHaveBeenCalled();
  });
});

describe('every kept page', () => {
  const kept = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app'], { encoding: 'utf8' })
    .split('\n').filter((file) => /\.tsx?$/.test(file) && !/__tests__/.test(file))
    .map((file) => ({ file, source: readFileSync(file, 'utf8') }))
    .filter(({ source }) => /^export const revalidate = [1-9]/m.test(source));

  it('is looked at', () => expect(kept.length).toBeGreaterThan(8));

  it.each(kept.map(({ file, source }) => [file, source]))('passes a failed read on: %s', (_file, source) => {
    const swallowed = [...source.matchAll(/\n(\s*)\} catch[^{]*\{([\s\S]*?)\n\1\}/g)].map(([, , body]) => body).filter((body) => !/\bthrow\b/.test(body));
    expect(swallowed).toEqual([]);
  });

  it('refuses to be kept with an empty menu', () => {
    const layout = readFileSync('app/[locale]/layout.tsx', 'utf8');
    const failure = layout.slice(layout.indexOf("console.error('Failed to fetch nav data in layout:'"), layout.indexOf('export default async function LocaleLayout'));
    expect(failure).toMatch(/phase-production-build'\) throw error;/);
    expect(failure.indexOf('noStore()')).toBeGreaterThan(-1);
    expect(failure.indexOf('noStore()')).toBeLessThan(failure.indexOf('return { destinations: [], categories: [] }'));
  });
});
