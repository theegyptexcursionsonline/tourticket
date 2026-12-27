/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';

// A form that is sent before the page's script has loaded is sent by the browser itself. Without
// `method="post"` that puts every named field, the password too, into the address, the history and the host's logs.
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }));
jest.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>, useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ signup: jest.fn(), login: jest.fn(), sessionError: null }) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), useSearchParams: () => new URLSearchParams() }));

import SignupClient from '@/app/[locale]/signup/SignupClient';

it('the sign-up form the server sends posts, with the password in it', () => {
  const html = renderToStaticMarkup(<SignupClient />);
  const [form] = html.match(/<form\b[^>]*>/g)!;
  expect(html).toMatch(/name="password"/);
  expect(form).toMatch(/method="post"/);
});

const personal = /type="(password|email|tel)"|\? "text" : "password"/;
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app', 'components'], { encoding: 'utf8' })
  .split('\n').filter((file) => file.endsWith('.tsx') && !/__tests__|\.test\./.test(file));

it('every form in a file that asks for a password, a mail address or a phone number posts', () => {
  const asking = files.map((file) => [file, readFileSync(file, 'utf8')] as const).filter(([, source]) => /<form\b/.test(source) && personal.test(source));
  expect(asking.length).toBeGreaterThan(12);
  expect(asking.filter(([, source]) => (source.match(/<form\b[^>]*/g) ?? []).some((form) => !form.includes('method="post"'))).map(([file]) => file)).toEqual([]);
});
