// Many stored page titles end with the year they were written for
// ("Khan Al-Khalili Cairo 2026 | Market Guide", "… Granite Wonders (2026)").
// Once that year has passed the title advertises an out-of-date page. The year
// is dropped rather than moved forward: a newer year would claim a review of
// the content that nobody made.

const YEAR_WINDOW = 3;

// A year beside one of these words dates a real event ("Cairo Marathon 2026",
// "COP27 2022", "Revolución 2011"): it is part of the name and stays. The list
// errs towards keeping the year; a missed label only leaves a title as stored.
const DATED_EVENT_WORDS = [
  // English
  'festival', 'marathon', 'conference', 'convention', 'summit', 'expo', 'exhibition', 'championship',
  'cup', 'tournament', 'games', 'olympics', 'election', 'elections', 'eclipse', 'anniversary', 'opening',
  'inauguration', 'concert', 'biennale', 'fair', 'forum', 'congress', 'race', 'rally', 'show', 'edition',
  'season', 'war', 'revolution', 'battle', 'earthquake', 'flood', 'ramadan', 'eid', 'christmas', 'easter',
  // Spanish
  'maratón', 'conferencia', 'cumbre', 'exposición', 'campeonato', 'copa', 'torneo', 'juegos', 'elecciones',
  'aniversario', 'inauguración', 'concierto', 'feria', 'congreso', 'carrera', 'edición', 'temporada',
  'guerra', 'revolución', 'batalla', 'terremoto', 'navidad', 'pascua',
  // French
  'conférence', 'sommet', 'exposition', 'championnat', 'coupe', 'tournoi', 'jeux', 'élections', 'éclipse',
  'anniversaire', 'foire', 'salon', 'congrès', 'course', 'édition', 'saison', 'guerre', 'révolution',
  'bataille', 'séisme', 'noël', 'pâques',
  // German
  'konferenz', 'gipfel', 'ausstellung', 'meisterschaft', 'pokal', 'turnier', 'spiele', 'wahl', 'wahlen',
  'finsternis', 'jubiläum', 'eröffnung', 'konzert', 'messe', 'kongress', 'rennen', 'ausgabe', 'saison',
  'krieg', 'schlacht', 'erdbeben', 'weihnachten', 'ostern',
  // Arabic
  'مهرجان', 'ماراثون', 'مؤتمر', 'قمة', 'بطولة', 'كأس', 'دورة', 'انتخابات', 'كسوف', 'ذكرى', 'افتتاح',
  'حفل', 'معرض', 'سباق', 'موسم', 'حرب', 'ثورة', 'معركة', 'زلزال', 'رمضان', 'عيد',
];
const DATED_EVENT = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${DATED_EVENT_WORDS.join('|')}|cop\\s?\\d{1,2})(?![\\p{L}\\p{N}])`,
  'iu',
);

/** The calendar year in UTC; callers may pass a fixed date in tests. */
const yearOf = (now: Date): number => now.getUTCFullYear();

/**
 * Remove a past year used as a label from a page title.
 *
 * Only a year from the last few years is treated as a label, and only where it
 * stands alone at the end of the title, before a separator, or in brackets.
 * A year inside a sentence, a range ("2026-2027", "2026/27"), the current or a
 * future year, historic years ("1973") and the year of a named event
 * ("Cairo Marathon 2026") are left exactly as written.
 */
export function titleWithoutPastYear(title: string, now: Date = new Date()): string {
  if (typeof title !== 'string' || !title) return title;
  if (DATED_EVENT.test(title)) return title;
  const currentYear = yearOf(now);

  const isPastLabel = (value: string): boolean => {
    const year = Number(value);
    return year < currentYear && year >= currentYear - YEAR_WINDOW;
  };

  const stripped = title
    // "(2026)" / "[2026]" with the space before it.
    .replace(/\s*[([](\d{4})[)\]]/g, (match, year: string) => (isPastLabel(year) ? '' : match))
    // "… 2026" at the end, "… 2026: …", or "… 2026 | …" before a spaced separator.
    .replace(
      /(\s+)(\d{4})(?=\s*$|:\s|\s+[|–—\-:·•]\s)/g,
      (match, _space: string, year: string, offset: number, whole: string) => {
        // "in 2026", "en 2026", "im Jahr 2026": part of a sentence, not a label.
        const before = whole.slice(0, offset).split(/\s+/).pop() ?? '';
        if (/^(in|en|im|em|للعام|عام|في|jahr|año|année)$/i.test(before)) return match;
        return isPastLabel(year) ? '' : match;
      },
    );
  // Titles without a past-year label are returned exactly as stored.
  if (stripped === title) return title;

  const cleaned = stripped
    // A label that sat alone between or after separators leaves one behind.
    .replace(/(\s[|–—·•])(?:\s+[|–—·•])+(?=\s)/g, '$1')
    .replace(/\s+[|–—\-:·•]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Never return an empty or separator-only title.
  return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : title;
}
