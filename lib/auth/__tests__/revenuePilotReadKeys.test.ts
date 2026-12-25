import type { revenuePilotMachineIdentity as Identity } from '@/lib/auth/revenuePilotMachineConfig';
import { configuredRevenuePilotMachineKeys, revenuePilotReadKeys } from '@/lib/auth/revenuePilotMachineConfig';

const MAIN = 'm'.repeat(32);
const READ = 'r'.repeat(64);
const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv;

/** A fresh module each time, because a problem is logged once per running instance. */
function identity(): typeof Identity {
  let loaded!: typeof Identity;
  jest.isolateModules(() => { loaded = jest.requireActual('@/lib/auth/revenuePilotMachineConfig').revenuePilotMachineIdentity; });
  return loaded;
}

describe('RevenuePilot read-only keys', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
  afterEach(() => warn.mockRestore());

  it('gives a read key read and nothing else, whatever the scopes setting says', () => {
    for (const scopes of ['', 'reader=write', 'reader=read|write']) {
      const found = identity()('reader', env({ REVENUEPILOT_READ_KEYS: `reader:${READ}`, REVENUEPILOT_HMAC_SCOPES: scopes }));
      expect(found?.secret).toBe(READ);
      expect([...found!.scopes]).toEqual(['read']);
    }
  });

  it('leaves the main keys exactly as they were', () => {
    const values = env({ REVENUEPILOT_HMAC_KEYS: `primary:${MAIN}`, REVENUEPILOT_HMAC_SCOPES: 'primary=read|write', REVENUEPILOT_READ_KEYS: `reader:${READ}` });
    expect([...configuredRevenuePilotMachineKeys(values)]).toEqual([['primary', MAIN]]);
    expect([...identity()('primary', values)!.scopes]).toEqual(['read', 'write']);
    expect(identity()('unknown', values)).toBeNull();
  });

  it('refuses an id that is in both settings and logs the id once, never a secret', () => {
    const values = env({ REVENUEPILOT_HMAC_KEYS: `shared:${MAIN}`, REVENUEPILOT_HMAC_SCOPES: 'shared=write', REVENUEPILOT_READ_KEYS: `shared:${READ}` });
    const resolve = identity();
    expect(resolve('shared', values)?.secret).toBe(MAIN);
    expect([...resolve('shared', values)!.scopes]).toEqual(['write']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('key id shared');
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/m{32}|r{32}/);
  });

  it('refuses the clash even when the main entry is itself too short to work', () => {
    const values = env({ REVENUEPILOT_HMAC_KEYS: 'shared:short', REVENUEPILOT_READ_KEYS: `shared:${READ}` });
    expect(identity()('shared', values)).toBeNull();
  });

  it('ignores malformed and repeated entries and reports positions, never values', () => {
    const { keys, problems } = revenuePilotReadKeys(env({
      REVENUEPILOT_READ_KEYS: ['no-separator-value', ':missing-id-value', 'tiny:tooshort', `bad id:${READ}`, ` reader:${READ} `, `reader:${MAIN}`, ''].join(','),
    }));
    expect([...keys]).toEqual([['reader', READ]]);
    expect(problems).toEqual([
      ...[1, 2, 3, 4].map((position) => `entry ${position} is malformed and was ignored`),
      'entry 6 repeats an earlier key id and was ignored',
    ]);
  });

  it('has no read key when the setting is absent', () => {
    expect(revenuePilotReadKeys(env({}))).toEqual({ keys: new Map(), problems: [] });
  });
});
