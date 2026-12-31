// Pre-sized copies of an image kept in /public.
//
// The site's image loader resizes Cloudinary and Unsplash photos at their CDN,
// but returns a local file unchanged, so every screen width used to download
// the one full-size file. A page that owns a large local image lists its
// pre-sized copies here and next/image picks the smallest one that still
// covers the width it asked for.

export interface StaticImageVariant {
  /** Pixel width of the file. */
  width: number;
  /** Public path of the file. */
  src: string;
}

/** The smallest copy at least `width` wide, or the largest copy there is. */
export function staticImageVariantFor(
  variants: readonly StaticImageVariant[],
  width: number,
): string {
  if (variants.length === 0) throw new Error('At least one image copy is required');
  const ascending = [...variants].sort((a, b) => a.width - b.width);
  return (ascending.find((variant) => variant.width >= width) ?? ascending[ascending.length - 1]).src;
}

/** A next/image `loader` over a fixed list of copies (client components only). */
export function staticImageVariantLoader(variants: readonly StaticImageVariant[]) {
  return ({ width }: { width: number }): string => staticImageVariantFor(variants, width);
}

/** The /egypt hero: 1536px original plus three smaller copies. */
export const EGYPT_HERO_VARIANTS: readonly StaticImageVariant[] = [
  { width: 640, src: '/egypt/hero-640.jpg' },
  { width: 828, src: '/egypt/hero-828.jpg' },
  { width: 1200, src: '/egypt/hero-1200.jpg' },
  { width: 1536, src: '/hero3.jpg' },
];
