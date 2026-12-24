import { planTranslations } from '../translationMerge';
import { localizeEntityFields } from '../contentLocalization';
import { pieceId } from '../translationSource';
import { changeOnCreate } from '../translationSave';

const before = { title: 'T', metaTitle: 'M', highlights: ['one', 'two', 'three'], translations: { ar: { title: 't', highlights: ['1', '2', '3'] } } };
const base = { ar: { title: 't', highlights: ['1', '2', '3'] } };
const plan = (english: string[], typed: string[] | undefined, loaded: unknown = base) => {
  const { set, changed } = planTranslations({ kind: 'tour', before, after: { ...before, highlights: english }, posted: { ar: { title: 't', ...(typed ? { highlights: typed } : {}) } }, base: loaded });
  const due = english.filter((text) => changed.ar?.includes(pieceId('highlights', text)));
  return { stored: set['translations.ar.highlights'] ?? before.translations.ar.highlights, due };
};

describe('a translated list edited together with its English', () => {
  it.each([
    ['nothing typed, one line reworded', ['one', 'TWO', 'three'], ['1', '2', '3'], ['1', '2', '3'], ['TWO']],
    ['nothing typed, one line added in the middle', ['one', 'new', 'two', 'three'], ['1', '2', '3'], ['1', 'new', '2', '3'], ['new']],
    ['the reworded line typed as well', ['one', 'TWO', 'three'], ['1', 'II', '3'], ['1', 'II', '3'], []],
    ['another line typed than the one reworded', ['one', 'TWO', 'three'], ['I', '2', '3'], ['I', '2', '3'], ['TWO']],
    ['a line corrected while the English was reordered', ['three', 'one', 'two'], ['I', '2', '3'], ['3', 'I', '2'], []],
    ['both put in the same new order by hand', ['three', 'one', 'two'], ['3', '1', '2'], ['3', '1', '2'], []],
    ['a line added to both', ['one', 'two', 'three', 'four'], ['1', '2', '3', '4'], ['1', '2', '3', '4'], []],
    ['a line removed from both', ['one', 'three'], ['1', '3'], ['1', '3'], []],
    ['a line corrected and an English line added', ['one', 'two', 'three', 'four'], ['I', '2', '3'], ['I', '2', '3', 'four'], ['four']],
    ['the same words used twice', ['one', 'one', 'three'], ['1', '2', '3'], ['1', '1', '3'], []],
  ])('%s', (_name, english, typed, stored, due) => {
    expect(plan(english, typed)).toEqual({ stored, due });
  });

  it('clears a list staff cleared, but never one that is only missing from the request', () => {
    expect(plan(['one', 'two', 'three'], []).stored).toEqual([]);
    expect(plan(['one', 'two', 'three'], undefined, null).stored).toEqual(['1', '2', '3']);
  });
});

it('ignores spacing, keeps unknown languages out and leaves an unlabelled field alone', () => {
  const { set, changed } = planTranslations({ kind: 'tour', before, after: { ...before, title: ' T ' }, posted: { $bad: { title: 'x' }, 'ar.title': { title: 'x' } } });
  expect(set).toEqual({});
  expect(changed.ar).toBeUndefined();
});

it('treats a search title taken from the title as changed with it', () => {
  const plain = { ...before, metaTitle: '' };
  const { changed } = planTranslations({ kind: 'tour', before: plain, after: { ...plain, title: 'New' } });
  expect(changed.ar).toEqual([pieceId('title', 'New'), pieceId('metaTitle', 'New')]);
});

it('writes over a stored null, which has no fields to update', () => {
  const after = { title: 'T' };
  expect(planTranslations({ kind: 'tour', before: { title: 'T', translations: null }, after, posted: { ar: { title: 'x' }, de: { title: 'y' } }, base: {} }).set)
    .toEqual({ translations: { ar: { title: 'x' }, de: { title: 'y' } } });
});

it('a new item owes everything except what staff typed', () => {
  const { changed, settled } = changeOnCreate('tour', { title: 'T', highlights: ['one'] }, { ar: { title: 'typed' } });
  expect(settled.ar).toEqual([pieceId('title', 'T')]);
  expect(changed.ar).not.toContain(pieceId('title', 'T'));
  expect(changed.de).toEqual(expect.arrayContaining([pieceId('title', 'T'), pieceId('highlights', 'one')]));
});

it('visitors get the English list while a translated one is empty', () => {
  expect(localizeEntityFields({ highlights: ['one'], translations: { ar: { highlights: [] } } }, 'ar', ['highlights']).highlights).toEqual(['one']);
});
