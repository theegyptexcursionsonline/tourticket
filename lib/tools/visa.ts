// Egypt visa guidance: which nationalities the official sources list for the e-visa or a visa on
// arrival, and the e-visa fee. The central tools service reviews both against the official
// portal every few weeks; this file is its copy for the minutes that service cannot be read.
//
// Until 29 Dec 2026 this was an older copy with rules of its own: a fee of 25 dollars instead of
// 30, "no visa required, 90 days" for seven nationalities and fixed stay lengths, none of which
// the official sources state today. Whatever they do not state is not claimed here.

const TOOLS_API_URL = (process.env.TOOLS_API_URL || 'https://foxes-tools-api-production.up.railway.app').replace(/\/+$/, '');

// Where third-party sites load the embeddable widget iframe from.
export const VISA_EMBED_SRC = `${TOOLS_API_URL}/embed/visa-checker.html`;

export const OFFICIAL_URL = 'https://visa2egypt.gov.eg/eVisa/Home';
/** US dollars, single entry, official portal; used only when the central figure cannot be read. */
export const EVISA_COST = 30;

export type VisaCategory = 'evisa_or_arrival' | 'embassy';

export interface Nationality { slug: string; name: string }
export interface CreditLink { name: string; url: string }

export interface VisaConfig {
  nationalities: Nationality[];
  links: CreditLink[];
  evisaCost: number;
  embedSrc: string;
}

/** Listed by the official sources for the e-visa and the visa on arrival, with the ISO code of the country. */
const LISTED: ReadonlyArray<Nationality & { code: string }> = [
  { slug: 'albania', name: 'Albania', code: 'AL' },
  { slug: 'armenia', name: 'Armenia', code: 'AM' },
  { slug: 'azerbaijan', name: 'Azerbaijan', code: 'AZ' },
  { slug: 'bahrain', name: 'Bahrain', code: 'BH' },
  { slug: 'belarus', name: 'Belarus', code: 'BY' },
  { slug: 'bolivia', name: 'Bolivia', code: 'BO' },
  { slug: 'bosnia-and-herzegovina', name: 'Bosnia and Herzegovina', code: 'BA' },
  { slug: 'bulgaria', name: 'Bulgaria', code: 'BG' },
  { slug: 'chile', name: 'Chile', code: 'CL' },
  { slug: 'colombia', name: 'Colombia', code: 'CO' },
  { slug: 'cyprus', name: 'Cyprus', code: 'CY' },
  { slug: 'ecuador', name: 'Ecuador', code: 'EC' },
  { slug: 'estonia', name: 'Estonia', code: 'EE' },
  { slug: 'iceland', name: 'Iceland', code: 'IS' },
  { slug: 'iraq', name: 'Iraq', code: 'IQ' },
  { slug: 'latvia', name: 'Latvia', code: 'LV' },
  { slug: 'lithuania', name: 'Lithuania', code: 'LT' },
  { slug: 'luxembourg', name: 'Luxembourg', code: 'LU' },
  { slug: 'macedonia', name: 'North Macedonia', code: 'MK' },
  { slug: 'malta', name: 'Malta', code: 'MT' },
  { slug: 'moldova', name: 'Moldova', code: 'MD' },
  { slug: 'monaco', name: 'Monaco', code: 'MC' },
  { slug: 'montenegro', name: 'Montenegro', code: 'ME' },
  { slug: 'paraguay', name: 'Paraguay', code: 'PY' },
  { slug: 'peru', name: 'Peru', code: 'PE' },
  { slug: 'qatar', name: 'Qatar', code: 'QA' },
  { slug: 'kosovo', name: 'Republic of Kosovo', code: 'XK' },
  { slug: 'san-marino', name: 'San Marino', code: 'SM' },
  { slug: 'singapore', name: 'Singapore', code: 'SG' },
  { slug: 'slovakia', name: 'Slovakia', code: 'SK' },
  { slug: 'slovenia', name: 'Slovenia', code: 'SI' },
  { slug: 'uruguay', name: 'Uruguay', code: 'UY' },
  { slug: 'vatican', name: 'Vatican City', code: 'VA' },
  { slug: 'venezuela', name: 'Venezuela', code: 'VE' },
  { slug: 'vietnam', name: 'Vietnam', code: 'VN' },
  { slug: 'taiwan', name: 'Taiwan', code: 'TW' },
  { slug: 'united-states', name: 'United States', code: 'US' },
  { slug: 'canada', name: 'Canada', code: 'CA' },
  { slug: 'united-kingdom', name: 'United Kingdom', code: 'GB' },
  { slug: 'ireland', name: 'Ireland', code: 'IE' },
  { slug: 'germany', name: 'Germany', code: 'DE' },
  { slug: 'france', name: 'France', code: 'FR' },
  { slug: 'italy', name: 'Italy', code: 'IT' },
  { slug: 'spain', name: 'Spain', code: 'ES' },
  { slug: 'netherlands', name: 'Netherlands', code: 'NL' },
  { slug: 'belgium', name: 'Belgium', code: 'BE' },
  { slug: 'austria', name: 'Austria', code: 'AT' },
  { slug: 'switzerland', name: 'Switzerland', code: 'CH' },
  { slug: 'portugal', name: 'Portugal', code: 'PT' },
  { slug: 'greece', name: 'Greece', code: 'GR' },
  { slug: 'poland', name: 'Poland', code: 'PL' },
  { slug: 'sweden', name: 'Sweden', code: 'SE' },
  { slug: 'norway', name: 'Norway', code: 'NO' },
  { slug: 'denmark', name: 'Denmark', code: 'DK' },
  { slug: 'finland', name: 'Finland', code: 'FI' },
  { slug: 'czechia', name: 'Czech Republic', code: 'CZ' },
  { slug: 'hungary', name: 'Hungary', code: 'HU' },
  { slug: 'romania', name: 'Romania', code: 'RO' },
  { slug: 'croatia', name: 'Croatia', code: 'HR' },
  { slug: 'australia', name: 'Australia', code: 'AU' },
  { slug: 'new-zealand', name: 'New Zealand', code: 'NZ' },
  { slug: 'japan', name: 'Japan', code: 'JP' },
  { slug: 'south-korea', name: 'South Korea', code: 'KR' },
  { slug: 'kuwait', name: 'Kuwait', code: 'KW' },
  { slug: 'oman', name: 'Oman', code: 'OM' },
  { slug: 'russia', name: 'Russia', code: 'RU' },
  { slug: 'ukraine', name: 'Ukraine', code: 'UA' },
  { slug: 'serbia', name: 'Serbia', code: 'RS' },
  { slug: 'georgia', name: 'Georgia', code: 'GE' },
  { slug: 'china', name: 'China', code: 'CN' },
  { slug: 'india', name: 'India', code: 'IN' },
  { slug: 'south-africa', name: 'South Africa', code: 'ZA' },
  { slug: 'brazil', name: 'Brazil', code: 'BR' },
  { slug: 'argentina', name: 'Argentina', code: 'AR' },
  { slug: 'mexico', name: 'Mexico', code: 'MX' },
  { slug: 'saudi-arabia', name: 'Saudi Arabia', code: 'SA' },
  { slug: 'uae', name: 'United Arab Emirates', code: 'AE' },
  { slug: 'malaysia', name: 'Malaysia', code: 'MY' },
];

const CODE = new Map(LISTED.map(({ slug, code }) => [slug, code]));

export const NATIONALITIES: Nationality[] = LISTED
  .map(({ slug, name }) => ({ slug, name }))
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * The list in the visitor's language and its alphabet; a country without a code keeps its
 * listed name. Made on the server: two engines may spell or sort a name differently.
 */
export function nationalitiesIn(list: Nationality[], locale: string): Nationality[] {
  if (locale === 'en') return list;
  const names = new Intl.DisplayNames([locale], { type: 'region' });
  return list
    .map(({ slug, name }) => {
      const code = CODE.get(slug);
      return { slug, name: (code && names.of(code)) || name };
    })
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** A listed nationality can use the e-visa; any other is sent to the official list or an embassy. */
export function checkVisa(slug: string, listed: Nationality[] = NATIONALITIES): VisaCategory {
  return listed.some((entry) => entry.slug === slug) ? 'evisa_or_arrival' : 'embassy';
}

const FALLBACK_LINK: CreditLink = { name: 'Egypt Excursions Online', url: 'https://egypt-excursionsonline.com' };

// Server-side: the reviewed list and fee, and the credit link for this host. Falls back to the
// copy above if the central service is unreachable.
export async function getVisaConfig(host: string): Promise<VisaConfig> {
  const base: VisaConfig = {
    nationalities: NATIONALITIES,
    links: [FALLBACK_LINK],
    evisaCost: EVISA_COST,
    embedSrc: VISA_EMBED_SRC,
  };
  try {
    const res = await fetch(
      `${TOOLS_API_URL}/v1/tools/visa-checker/config?host=${encodeURIComponent(host)}`,
      { next: { revalidate: 300 }, signal: AbortSignal.timeout(4000) },
    );
    if (!res.ok) return base;
    const data = (await res.json()) as Partial<VisaConfig>;
    return {
      ...base,
      nationalities: Array.isArray(data.nationalities) && data.nationalities.length ? data.nationalities : base.nationalities,
      links: Array.isArray(data.links) && data.links.length ? data.links : base.links,
      evisaCost: typeof data.evisaCost === 'number' && data.evisaCost > 0 ? data.evisaCost : base.evisaCost,
    };
  } catch {
    return base;
  }
}
