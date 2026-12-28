import React from 'react';
import { act, renderHook } from '@testing-library/react';

// #3342, 28 Dec 2026: a double click on the heart of a trip page sent the trip twice.
jest.unmock('@/contexts/WishlistContext');
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'g' }, isAuthenticated: true, token: 'guest' }) }));
import { WishlistProvider, useWishlist } from '@/contexts/WishlistContext';

const trip = { _id: 't1', title: 'Nile' } as never;
let sent: string[];
let answers: Array<() => void>;
beforeEach(() => {
  sent = [];
  answers = [];
  localStorage.clear();
  global.fetch = jest.fn((url: string, init?: RequestInit) => {
    if (!init?.method) return Promise.resolve({ ok: true, json: async () => ({ success: true, wishlist: [] }) });
    sent.push(`${init.method} ${url}`);
    return new Promise((resolve) => answers.push(() => resolve({ ok: true, json: async () => ({ success: true }) })));
  }) as never;
});
const wrapper = ({ children }: { children: React.ReactNode }) => <WishlistProvider>{children}</WishlistProvider>;
const start = async () => {
  const hook = renderHook(() => useWishlist(), { wrapper });
  await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
  return hook;
};

it('two clicks before the page is drawn again send the trip once', async () => {
  const { result } = await start();
  await act(async () => { const { addToWishlist } = result.current; void addToWishlist(trip); void addToWishlist(trip); });
  expect(sent).toEqual(['POST /api/user/wishlist']);
  expect(result.current.wishlist).toHaveLength(1);
});

it('taken off again while the first press is being answered: that is sent too, after it', async () => {
  const { result } = await start();
  await act(async () => { void result.current.addToWishlist(trip); });
  await act(async () => { void result.current.removeFromWishlist('t1'); });
  expect(result.current.isWishlisted('t1')).toBe(false);
  expect(sent).toEqual(['POST /api/user/wishlist']);
  await act(async () => { answers[0](); });
  expect(sent).toEqual(['POST /api/user/wishlist', 'DELETE /api/user/wishlist?tourId=t1']);
  await act(async () => { answers[1](); });
  // And back on the list.
  await act(async () => { void result.current.addToWishlist(trip); });
  expect(sent).toHaveLength(3);
  expect(result.current.isWishlisted('t1')).toBe(true);
});
