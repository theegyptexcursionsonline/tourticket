import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import Header from '@/components/Header';

// The outside search index also remembers withdrawn trips and articles; on 28 Dec 2026 the box
// offered "Revenue Execution E2E Tour, 4 hours days, $100", a page that was not there.
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn(), back: jest.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, logout: jest.fn() }) }));
jest.mock('algoliasearch/lite', () => ({ liteClient: () => ({}) }));
jest.mock('react-instantsearch', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  const Which = React.createContext('');
  const found: Record<string, unknown[]> = {
    blogs: [{ objectID: 'b1', title: 'Weather now', slug: 'weather' }, { objectID: 'b2', title: 'Withdrawn article', slug: 'old' }],
    trips: [{ objectID: 't0', title: 'Withdrawn trip', slug: 'gone', price: 100 }, { objectID: 't1', title: 'Nile trip', slug: 'nile', duration: '4 hours', price: 100 }],
  };
  return {
    InstantSearch: ({ children }: { children: React.ReactNode }) => children,
    Index: ({ indexName, children }: { indexName: string; children: React.ReactNode }) => <Which.Provider value={indexName}>{children}</Which.Provider>,
    Configure: () => null,
    useSearchBox: () => ({ refine: () => undefined }),
    useInstantSearch: () => ({
      status: mockAnswers.status,
      scopedResults: ['foxes_technology', 'destinations', 'categories', 'blogs'].map((index) => ({
        results: { index, query: 'nile', hits: !mockAnswers.found ? [] : index === 'blogs' ? found.blogs : index === 'foxes_technology' ? found.trips : [] },
      })),
    }),
    useHits: () => {
      const name = React.useContext(Which);
      return { hits: name === 'blogs' ? found.blogs : /destinations|categories/.test(name) ? [] : found.trips };
    },
  };
});

// What each index answered, for the line that says nothing was found.
let mockAnswers: { status: string; found: boolean } = { status: 'idle', found: true };
const search = async () => {
  render(<Header />);
  fireEvent.click(screen.getByRole('button', { name: 'header.openSearch' }));
  fireEvent.change(await screen.findByPlaceholderText('search.searchToursInEgypt'), { target: { value: 'nile' } });
};

it('offers only what is on the site, at the price a guest sees there', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ trips: { t1: 45 }, articles: ['b1'] }) })) as never;
  await search();
  expect(await screen.findByText('Nile trip')).toBeInTheDocument();
  expect(screen.getByText('Weather now')).toBeInTheDocument();
  expect(screen.queryByText(/Withdrawn/)).toBeNull();
  expect(screen.getByText('4 hours')).toBeInTheDocument();
  expect(document.body.textContent).toMatch(/45/);
  expect(document.body.textContent).not.toMatch(/\$100|hours days/);
});

it('offers nothing it cannot vouch for', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })) as never;
  await search();
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/search/on-sale'));
  expect(screen.queryByText('Nile trip')).toBeNull();
  expect(screen.queryByText(/Withdrawn/)).toBeNull();
});

describe('when there is nothing to show, the box says so', () => {
  const onSale = (trips: Record<string, number>, articles: string[]) => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ trips, articles }) })) as never;
  };
  afterEach(() => { mockAnswers = { status: 'idle', found: true }; });

  it('nothing found, and also when all that was found is withdrawn', async () => {
    onSale({}, []);
    await search();
    expect(await screen.findByText(/noResults/)).toBeInTheDocument();
  });

  it('not while something is shown', async () => {
    onSale({ t1: 45 }, []);
    await search();
    await screen.findByText('Nile trip');
    expect(screen.queryByText(/noResults|notAnswering/)).toBeNull();
  });

  it('a search that did not answer is not "nothing found"', async () => {
    mockAnswers = { status: 'error', found: false };
    onSale({ t1: 45 }, []);
    await search();
    expect(await screen.findByText(/notAnswering/)).toBeInTheDocument();
    expect(screen.queryByText(/noResults/)).toBeNull();
  });
});
