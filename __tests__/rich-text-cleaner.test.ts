/** @jest-environment node */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * The cleaner's package ships as an ES module that Jest cannot load, so its
 * security tests are written for Node's own runner. This runs them with the real
 * package as part of the normal suite, and fails when any of them fails.
 */
it('the rich text cleaner passes its security tests with the installed package', () => {
  const root = path.resolve(__dirname, '..');
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--test', '--test-reporter=tap', 'scripts/tests/sanitizeHtml.security-test.ts'],
    { cwd: root, encoding: 'utf8', timeout: 60_000, env },
  );
  const output = `${result.stdout}\n${result.stderr}`;
  expect({ status: result.status, output: result.status === 0 ? '' : output }).toEqual({ status: 0, output: '' });
  expect(Number(output.match(/^# pass (\d+)$/m)?.[1])).toBeGreaterThanOrEqual(5);
}, 90_000);
