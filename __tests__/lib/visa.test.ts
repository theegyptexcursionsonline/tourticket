import { checkVisa, EVISA_COST, getVisaConfig, NATIONALITIES } from '@/lib/tools/visa';
import { FALLBACK_CONFIG } from '@/lib/toolsApi';
import texts from '@/content/pages/en.json';

const realFetch = global.fetch;
afterEach(() => { global.fetch = realFetch; });
const answer = (body: unknown, ok = true) => { global.fetch = jest.fn(async () => ({ ok, json: async () => body })) as unknown as typeof fetch; };

describe('visa checker', () => {
  it('sends a listed nationality to the e-visa and any other to the official list or an embassy', () => {
    for (const slug of ['united-states', 'germany', 'india', 'qatar', 'saudi-arabia']) expect(checkVisa(slug)).toBe('evisa_or_arrival');
    for (const slug of ['atlantis', '__other', '']) expect(checkVisa(slug)).toBe('embassy');
    expect(NATIONALITIES).toHaveLength(78);
    expect(NATIONALITIES.map(({ name }) => name)).toEqual([...NATIONALITIES.map(({ name }) => name)].sort((a, b) => a.localeCompare(b)));
  });

  it('claims nothing the official sources do not state: no visa-free stay, no days, no arrival fee', () => {
    const shown = JSON.stringify(texts.visa);
    expect(shown).not.toMatch(/visa-free|No visa required|\b(30|90) days|\$\d/i);
    expect(texts.visa.disclaimer).toMatch(/guidance only/i);
    expect(texts.visa.results.evisa_or_arrival.steps[0]).toContain('https://visa2egypt.gov.eg/eVisa/Home');
  });

  it('takes the reviewed fee and list from the central service, and its own copy when that cannot be read', async () => {
    answer({ evisaCost: 35, nationalities: [{ slug: 'peru', name: 'Peru' }] });
    expect(await getVisaConfig('x')).toMatchObject({ evisaCost: 35, nationalities: [{ slug: 'peru' }] });
    answer({ evisaCost: null, nationalities: [] });
    expect(await getVisaConfig('x')).toMatchObject({ evisaCost: EVISA_COST, nationalities: NATIONALITIES });
    answer({}, false);
    expect((await getVisaConfig('x')).evisaCost).toBe(EVISA_COST);
    global.fetch = jest.fn(async () => { throw new Error('away'); }) as unknown as typeof fetch;
    expect((await getVisaConfig('x')).nationalities).toBe(NATIONALITIES);
    // The two tools must not name two different fees.
    expect(FALLBACK_CONFIG.visaPerPerson).toBe(EVISA_COST);
  });
});
