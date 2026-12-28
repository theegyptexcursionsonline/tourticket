import { logNodeRuntime } from '../lib/node-runtime.mjs';

// Scheduled keep-warm ping. After a quiet time the next visitor pays for a new
// server: its code, its database connections and the page's own code. Every five
// minutes this asks for one cheap database-backed route and then for a trip page,
// whose code also serves the city, category and attraction pages.
//
// One after the other, and each scheduled job in its own minute: asked at the same
// moment they would start several servers, and visitors would be spread over all of
// them instead of finding the one that is ready.
const TARGETS = [
  'https://dashboard2.egypt-excursionsonline.com/api/hero-settings',
  'https://egypt-excursionsonline.com/marsa-mubarak-boat-trip-snorkel-with-dugongs-giant-turtles',
];

const ask = async (url) => {
  const started = Date.now();
  try {
    const response = await fetch(url, { headers: { 'user-agent': 'eeo-keep-warm/1.0' } });
    await response.text?.();
    return `${url} -> ${response.status} in ${Date.now() - started}ms`;
  } catch (error) {
    return `ping failed: ${error}`;
  }
};

const keepWarm = async () => {
  logNodeRuntime('keep-warm');
  for (const url of TARGETS) console.log(await ask(url));
  return new Response('ok');
};

export default keepWarm;

export const config = {
  schedule: '*/5 * * * *',
};
