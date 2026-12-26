const nextJest = require('next/jest')

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files in your test environment
  dir: './',
})

// Add any custom config to be passed to Jest
const customJestConfig = {
  // Runs before any test file loads the database driver or the in-memory server.
  setupFiles: ['<rootDir>/test-support/driver-runtime-adapter.cjs'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  // Suites with a real database start a process; five seconds is a unit-test budget
  // and failed them on a busy machine. The app's service allows the same time.
  testTimeout: 30_000,
  testEnvironment: 'jest-environment-jsdom',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    // Stub out ESM-only markdown ecosystem packages
    '^react-markdown$': '<rootDir>/__mocks__/react-markdown.js',
    '^remark-gfm$': '<rootDir>/__mocks__/remark-gfm.js',
    '^rehype-raw$': '<rootDir>/__mocks__/rehype-raw.js',
    '^rehype-sanitize$': '<rootDir>/__mocks__/rehype-sanitize.js',
  },
  // Transform ESM-only packages that Jest cannot parse natively
  transformIgnorePatterns: [
    'node_modules/(?!(next-intl|use-intl|intl-messageformat)/)',
  ],
  collectCoverageFrom: [
    'components/**/*.{js,jsx,ts,tsx}',
    'app/**/*.{js,jsx,ts,tsx}',
    '!**/*.d.ts',
    '!**/node_modules/**',
    '!**/.next/**',
  ],
  testMatch: [
    '**/__tests__/**/*.[jt]s?(x)',
    '**/?(*.)+(spec|test).[jt]s?(x)',
  ],
  // Playwright e2e tests must be excluded — they use Playwright's own runner
  testPathIgnorePatterns: [
    '/node_modules/',
    '/.next/',
    '/.netlify/',
    '/e2e/',
    // Agent worktrees hold stale checkouts whose tests resolve @/ against the
    // live repo root — running them produces false failures.
    '/.claude/',
  ],
  // Also keep worktrees out of the haste map: their __mocks__ copies collide
  // with the repo's own manual mocks ("duplicate manual mock found").
  // These were two separate keys, so the second silently replaced the first and
  // `.claude/` was never actually ignored — one array, both entries.
  modulePathIgnorePatterns: [
    '<rootDir>/.claude/',
    '<rootDir>/.netlify/',
  ],
}

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
module.exports = createJestConfig(customJestConfig)
