import { titleWithoutPastYear } from '@/lib/seo/titleYear';

const in2026 = new Date('2026-12-31T23:59:59Z');
const in2027 = new Date('2027-01-01T00:00:00Z');

describe('titleWithoutPastYear', () => {
  it('leaves every title untouched while its year is still the current year', () => {
    for (const title of [
      'Khan Al-Khalili Cairo 2026 | Market Guide',
      'Aswan Sculpture Park: Modern Art & Granite Wonders (2026)',
      'معالم دهب | الحفرة الزرقاء، الشواطئ وأفضل المواقع 2026',
    ]) {
      expect(titleWithoutPastYear(title, in2026)).toBe(title);
    }
  });

  it('drops a past year used as a label, in every language the site serves', () => {
    const cases: Array<[string, string]> = [
      ['Khan Al-Khalili Cairo 2026 | Market Guide', 'Khan Al-Khalili Cairo | Market Guide'],
      ['Aswan Sculpture Park: Modern Art & Granite Wonders (2026)', 'Aswan Sculpture Park: Modern Art & Granite Wonders'],
      ['خان الخليلي القاهرة 2026 | دليل السوق والتسوق', 'خان الخليلي القاهرة | دليل السوق والتسوق'],
      ['متحف الجيولوجيا المصري في القاهرة (2026)', 'متحف الجيولوجيا المصري في القاهرة'],
      ['Hurghada Touren & Ausflüge 2026 | Ägypten Ausflüge', 'Hurghada Touren & Ausflüge | Ägypten Ausflüge'],
      ['Tours y Excursiones en Asuán 2026 | Excursiones en Egipto', 'Tours y Excursiones en Asuán | Excursiones en Egipto'],
      ['Excursiones de un día desde Dahab 2026', 'Excursiones de un día desde Dahab'],
      ['Pferdetour in der Makadi-Bucht von Hurghada | 2026', 'Pferdetour in der Makadi-Bucht von Hurghada'],
      ['Parc Aquatique Aqua Blue Sharm El Sheikh : Guide (2026)', 'Parc Aquatique Aqua Blue Sharm El Sheikh : Guide'],
      ['Luxor Guide 2025 | Temples', 'Luxor Guide | Temples'],
    ];
    for (const [stored, shown] of cases) {
      expect(titleWithoutPastYear(stored, in2027)).toBe(shown);
    }
  });

  it('never writes a newer year into a title', () => {
    const shown = titleWithoutPastYear('Khan Al-Khalili Cairo 2026 | Market Guide', in2027);
    expect(shown).not.toMatch(/2027/);
  });

  it('keeps the year of a dated event', () => {
    for (const title of [
      'Cairo Marathon 2026 | Route & Results',
      'El Gouna Film Festival 2025',
      'COP27 2024 | Sharm El Sheikh Venue Guide',
      'Sharm El Sheikh Climate Summit (2026)',
      'Solar Eclipse Luxor 2026',
      'Grand Egyptian Museum Opening 2025 | What Happened',
      'Maratón de las Pirámides 2026',
      'Festival du film d’El Gouna 2026',
      'Luxor Marathon 2026 | Ergebnisse',
      'مهرجان الجونة السينمائي 2026',
      'Ramadan 2026 | Opening Hours in Cairo',
    ]) {
      expect(titleWithoutPastYear(title, in2027)).toBe(title);
    }
  });

  it('keeps historic years, year ranges, and years inside a sentence', () => {
    for (const title of [
      'October War Panorama 1973 | Cairo Museum',
      'Tutankhamun Discovery 1922',
      'Egyptian Revolution 2011 | Tahrir Square Walk',
      'Abu Simbel Relocation 1968',
      'Luxor Guide 2022 | Temples',
      'Hurghada Holidays: Complete Guide 2026 & 2027',
      'Sharm El Sheikh Holidays: Complete 2026/2027 Guide',
      'Nile Cruises 2026-2027 | Prices',
      'Tumba de Ay en Luxor | Explora KV23 en 2026',
      'Ägypten Tagesausflüge | Ägypten 2026 erkunden',
      '2026 Guide to Cairo',
      'Best Tours 2027 | Cairo',
      'Best Tours 2028 | Cairo',
      'Room 2026 Hotel Tour',
    ]) {
      expect(titleWithoutPastYear(title, in2027)).toBe(title);
    }
  });

  it('returns titles without a year, and empty values, exactly as given', () => {
    expect(titleWithoutPastYear('Egypt Tours & Experiences | Egypt Excursions Online', in2027))
      .toBe('Egypt Tours & Experiences | Egypt Excursions Online');
    expect(titleWithoutPastYear('Cairo Tour - ', in2027)).toBe('Cairo Tour - ');
    expect(titleWithoutPastYear('', in2027)).toBe('');
    expect(titleWithoutPastYear('2026', in2027)).toBe('2026');
    expect(titleWithoutPastYear('(2026)', in2027)).toBe('(2026)');
  });
});
