import { fireEvent, render, screen } from '@testing-library/react';
import TourCard from '@/components/shared/TourCard';

const mockAdd = jest.fn(), mockRemove = jest.fn();
let mockSaved = false;
jest.mock('@/contexts/WishlistContext', () => ({ useWishlist: () => ({ addToWishlist: mockAdd, removeFromWishlist: mockRemove, isWishlisted: () => mockSaved }) }));
jest.mock('@/i18n/routing', () => ({ Link: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, useRouter: () => ({ push: jest.fn() }) }));

it('a double click on the heart saves the trip and leaves it saved; a later click takes it off', () => {
  const card = <TourCard tour={{ _id: 't1', title: 'Nile', slug: 'nile', image: '/t.jpg', duration: '4 hours' } as never} />;
  const { rerender } = render(card);
  const heart = () => screen.getByRole('button', { name: /wishlist/i });
  fireEvent.click(heart(), { detail: 1 });
  mockSaved = true;
  rerender(<div>{card}</div>);
  fireEvent.click(heart(), { detail: 2 });
  expect([mockAdd.mock.calls.length, mockRemove.mock.calls.length]).toEqual([1, 0]);
  fireEvent.click(heart(), { detail: 1 });
  expect(mockRemove).toHaveBeenCalledWith('t1');
});
