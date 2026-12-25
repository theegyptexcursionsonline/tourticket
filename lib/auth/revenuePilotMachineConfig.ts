export function configuredRevenuePilotMachineKeys(env: NodeJS.ProcessEnv = process.env): Map<string, string> {
  const raw = env.REVENUEPILOT_HMAC_KEYS || '';
  const entries: Array<[string, string]> = raw.split(',').map((entry) => entry.trim()).filter(Boolean).flatMap((entry) => {
    const separator = entry.indexOf(':');
    if (separator <= 0) return [];
    const pair: [string, string] = [entry.slice(0, separator), entry.slice(separator + 1)];
    return pair[1].length >= 32 ? [pair] : [];
  });
  return new Map(entries);
}

export function revenuePilotMachineScopes(keyId: string, env: NodeJS.ProcessEnv = process.env) {
  const raw = env.REVENUEPILOT_HMAC_SCOPES || '';
  const entry = raw.split(',').map((value) => value.trim()).find((value) => value.startsWith(`${keyId}=`));
  return new Set((entry?.slice(keyId.length + 1) || '').split('|').map((value) => value.trim()).filter(Boolean));
}

const READ_KEY_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** Every id named in the main setting, including entries too short to be used. */
function mainKeyIds(env: NodeJS.ProcessEnv) {
  return new Set((env.REVENUEPILOT_HMAC_KEYS || '').split(',').map((entry) => entry.trim().split(':', 1)[0].trim()).filter(Boolean));
}

/**
 * Keys that may read and can never write, held apart from REVENUEPILOT_HMAC_KEYS
 * so one can be added or removed without rewriting a hidden setting that cannot
 * be read back. An id already used by the main setting is refused here: it must
 * never be unclear which secret, or which permission, belongs to an id.
 * Problems name a position or an id already known to be public, never a value.
 */
export function revenuePilotReadKeys(env: NodeJS.ProcessEnv = process.env): { keys: Map<string, string>; problems: string[] } {
  const keys = new Map<string, string>();
  const problems: string[] = [];
  const taken = mainKeyIds(env);
  (env.REVENUEPILOT_READ_KEYS || '').split(',').forEach((raw, index) => {
    const entry = raw.trim();
    if (!entry) return;
    const separator = entry.indexOf(':');
    const keyId = entry.slice(0, Math.max(separator, 0));
    const secret = entry.slice(separator + 1);
    if (separator <= 0 || !READ_KEY_ID.test(keyId) || secret.length < 32) {
      problems.push(`entry ${index + 1} is malformed and was ignored`);
    } else if (taken.has(keyId)) {
      problems.push(`key id ${keyId} is also in REVENUEPILOT_HMAC_KEYS and was refused as a read key`);
    } else if (keys.has(keyId)) {
      problems.push(`entry ${index + 1} repeats an earlier key id and was ignored`);
    } else {
      keys.set(keyId, secret);
    }
  });
  return { keys, problems };
}

const reported = new Set<string>();

/** One log line per problem per running instance; a sync every few minutes must not flood the log. */
function reportReadKeyProblems(problems: string[]) {
  for (const problem of problems) {
    if (reported.has(problem)) continue;
    reported.add(problem);
    console.warn(`REVENUEPILOT_READ_KEYS: ${problem}`);
  }
}

/** The secret and permissions of one key id, or null when the id is unknown. */
export function revenuePilotMachineIdentity(keyId: string, env: NodeJS.ProcessEnv = process.env): { secret: string; scopes: Set<string> } | null {
  const read = revenuePilotReadKeys(env);
  reportReadKeyProblems(read.problems);
  const mainSecret = configuredRevenuePilotMachineKeys(env).get(keyId);
  if (mainSecret) return { secret: mainSecret, scopes: revenuePilotMachineScopes(keyId, env) };
  const readSecret = read.keys.get(keyId);
  // Fixed here on purpose: REVENUEPILOT_HMAC_SCOPES cannot widen a read key.
  return readSecret ? { secret: readSecret, scopes: new Set(['read']) } : null;
}

export function revenuePilotMachineConfiguration(env: NodeJS.ProcessEnv = process.env) {
  const configuredKeys = configuredRevenuePilotMachineKeys(env);
  const configuredScopes = [...configuredKeys.keys()].map((keyId) => revenuePilotMachineScopes(keyId, env));
  return {
    hmacKeysConfigured: configuredKeys.size > 0,
    dualHmacKeysConfigured: configuredKeys.size >= 2,
    readScopeConfigured: configuredScopes.some((entry) => entry.has('read')),
    writeScopeConfigured: configuredScopes.some((entry) => entry.has('write')),
    // Separate from the fields above, which describe the main setting only and
    // gate price writing.
    readOnlyKeyConfigured: revenuePilotReadKeys(env).keys.size > 0,
  };
}
