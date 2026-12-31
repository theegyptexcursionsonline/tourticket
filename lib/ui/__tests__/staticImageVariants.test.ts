import fs from 'node:fs';
import path from 'node:path';
import {
  EGYPT_HERO_VARIANTS,
  staticImageVariantFor,
  staticImageVariantLoader,
} from '@/lib/ui/staticImageVariants';

const publicFile = (src: string) => path.join(process.cwd(), 'public', src);

/** Pixel size read from the file itself (PNG header or JPEG frame marker). */
function imageSize(src: string): { width: number; height: number } {
  const data = fs.readFileSync(publicFile(src));
  if (data.readUInt32BE(0) === 0x89504e47) {
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  expect(data.readUInt16BE(0)).toBe(0xffd8);
  let offset = 2;
  while (offset < data.length) {
    const marker = data.readUInt16BE(offset);
    const length = data.readUInt16BE(offset + 2);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      return { width: data.readUInt16BE(offset + 7), height: data.readUInt16BE(offset + 5) };
    }
    offset += 2 + length;
  }
  throw new Error(`No size found in ${src}`);
}

const ratio = ({ width, height }: { width: number; height: number }) => width / height;

describe('staticImageVariantFor', () => {
  const copies = [
    { width: 1200, src: '/c-1200.jpg' },
    { width: 640, src: '/c-640.jpg' },
    { width: 828, src: '/c-828.jpg' },
  ];

  it('picks the smallest copy that covers the requested width', () => {
    expect(staticImageVariantFor(copies, 360)).toBe('/c-640.jpg');
    expect(staticImageVariantFor(copies, 640)).toBe('/c-640.jpg');
    expect(staticImageVariantFor(copies, 641)).toBe('/c-828.jpg');
    expect(staticImageVariantFor(copies, 1080)).toBe('/c-1200.jpg');
  });

  it('falls back to the largest copy and refuses an empty list', () => {
    expect(staticImageVariantFor(copies, 1600)).toBe('/c-1200.jpg');
    expect(() => staticImageVariantFor([], 640)).toThrow();
    expect(staticImageVariantLoader(copies)({ width: 750 })).toBe('/c-828.jpg');
  });
});

describe('the /egypt page images', () => {
  // Every width next/image can ask for (next.config.ts deviceSizes).
  const REQUESTED = [360, 414, 640, 750, 828, 1080, 1200, 1600];

  it('serves phones a hero copy far smaller than the full-size file', () => {
    const original = fs.statSync(publicFile('/hero3.jpg')).size;
    const phone = fs.statSync(publicFile(staticImageVariantFor(EGYPT_HERO_VARIANTS, 414))).size;
    const largePhone = fs.statSync(publicFile(staticImageVariantFor(EGYPT_HERO_VARIANTS, 1200))).size;
    expect(phone).toBeLessThan(60 * 1024);
    expect(largePhone).toBeLessThan(original * 0.5);
    expect(staticImageVariantFor(EGYPT_HERO_VARIANTS, 1600)).toBe('/hero3.jpg');
  });

  it('keeps every hero copy a resize of the hero already in use: same shape, declared width, on disk', () => {
    const original = imageSize('/hero3.jpg');
    for (const width of REQUESTED) {
      expect(fs.existsSync(publicFile(staticImageVariantFor(EGYPT_HERO_VARIANTS, width)))).toBe(true);
    }
    for (const variant of EGYPT_HERO_VARIANTS) {
      const size = imageSize(variant.src);
      expect(size.width).toBe(variant.width);
      expect(size.width).toBeLessThanOrEqual(original.width);
      expect(Math.abs(ratio(size) - ratio(original))).toBeLessThan(0.01);
    }
  });

  it('shows the same four gallery photos, in the same order, as right-sized copies', () => {
    const page = fs.readFileSync(path.join(process.cwd(), 'app/[locale]/egypt/page.tsx'), 'utf8');
    const listed = page.match(/const GALLERY = \[([^\]]+)\]/)?.[1].match(/'[^']+'/g)?.map((entry) => entry.slice(1, -1));
    expect(listed).toEqual(['/egypt/gallery-1.jpg', '/egypt/gallery-2.jpg', '/egypt/gallery-3.jpg', '/egypt/gallery-4.jpg']);

    // The photos the gallery showed before, in the order the alt texts describe them.
    const originals = ['/pyramid.png', '/pyramid3.png', '/pyramid2.png', '/image.png'];
    originals.forEach((source, index) => {
      const before = imageSize(source);
      const after = imageSize(listed![index]);
      expect(Math.abs(ratio(after) - ratio(before))).toBeLessThan(0.01);
      expect(after.width).toBeLessThanOrEqual(Math.min(before.width, 800));
      expect(fs.statSync(publicFile(listed![index])).size).toBeLessThan(200 * 1024);
      expect(fs.statSync(publicFile(listed![index])).size).toBeLessThan(fs.statSync(publicFile(source)).size);
    });
  });
});
