import fs from 'node:fs';
import path from 'node:path';
import { flattenMessages, messagesFor, SITE_LOCALES } from '@/test-support/blogIntl';

// A label asked for under the wrong name prints its key: the footer's chat button
// was read out as "footer.footer.openChat" (24 Dec 2026). Component tests that
// stand in for the translations cannot see that, so the keys are checked here.
const root = process.cwd();
const files: string[] = [];
const collect = (folder: string) => {
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const name = path.join(folder, entry.name);
    if (entry.isDirectory()) { if (entry.name !== '__tests__') collect(name); }
    else if (name.endsWith('.tsx') && !name.includes('.test.')) files.push(name);
  }
};
['app/[locale]', 'components', 'contexts'].forEach(collect);

/** `t('key')` calls of one file, each with the namespaces its `t` is bound to there. */
function keysIn(source: string): Array<{ key: string; namespaces: string[] }> {
  const bound = new Map<string, string[]>();
  for (const [, name, plain, inObject] of source.matchAll(/const (\w+) = (?:await )?(?:use|get)Translations\((?:'([^']*)'|\{[^}]*namespace: '([^']*)'[^}]*\})?\)/g)) {
    bound.set(name, [...(bound.get(name) ?? []), plain ?? inObject ?? '']);
  }
  return [...bound].flatMap(([name, namespaces]) =>
    [...source.matchAll(new RegExp(`(?<![\\w.$])${name}(?:\\.(?:rich|raw|markup))?\\('([^'$]+)'`, 'g'))].map(([, key]) => ({ key, namespaces })));
}

it.each([...SITE_LOCALES])('every label the pages ask for exists in %s', (locale) => {
  const words = Object.keys(flattenMessages(messagesFor(locale)));
  const known = new Set(words);
  const exists = (key: string) => {
    if (known.has(key) || words.some((word) => word.startsWith(`${key}.`))) return true;
    // Lists (`t.raw('items')`) are not single words.
    const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messagesFor(locale));
    return value !== undefined;
  };
  let checked = 0;
  const missing = files.flatMap((file) => keysIn(fs.readFileSync(path.join(root, file), 'utf8'))
    .filter(({ key, namespaces }) => { checked += 1; return !namespaces.some((namespace) => exists(namespace ? `${namespace}.${key}` : key)); })
    .map(({ key, namespaces }) => `${file}: ${namespaces.join('|')} ${key}`));
  expect(missing).toEqual([]);
  expect(checked).toBeGreaterThan(800);
});
