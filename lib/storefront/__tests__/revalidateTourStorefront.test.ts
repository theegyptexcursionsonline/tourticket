import { revalidatePath, revalidateTag } from 'next/cache';
import { revalidateStorefrontContent } from '@/lib/storefront/revalidateTourStorefront';

jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

describe('storefront cache revalidation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('purges the complete localized storefront', () => {
    expect(revalidateStorefrontContent()).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
    expect(revalidatePath).toHaveBeenCalledWith('/[locale]', 'layout');
    expect(revalidateTag).toHaveBeenCalledWith('destination-pages', { expire: 0 });
    expect(revalidateTag).toHaveBeenCalledWith('category-pages', { expire: 0 });
    // Nothing may be shown once more after the save.
    expect(jest.mocked(revalidateTag).mock.calls.every(([, how]) => typeof how === 'object' && how?.expire === 0)).toBe(true);
  });

  it('does not fail a completed content write when cache purging throws', () => {
    jest.mocked(revalidatePath).mockImplementationOnce(() => {
      throw new Error('cache unavailable');
    });
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(revalidateStorefrontContent()).toBe(false);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
