// The blog list from its second page on: a real address, so older articles can be
// reached before the page's code has arrived and by search engines.
export { default, generateMetadata } from '../../page';

export const revalidate = 1800;

// Built when first asked for.
export function generateStaticParams() {
  return [];
}
