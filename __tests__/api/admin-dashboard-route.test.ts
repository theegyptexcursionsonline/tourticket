export {};

const mockRequireAdminAuth = jest.fn();
const mockTourCountDocuments = jest.fn();
const mockBookingCountDocuments = jest.fn();
const mockBookingDistinct = jest.fn();
const mockBookingAggregate = jest.fn();
const mockBookingFind = jest.fn();
const mockGetMonthlyRevenueSeries = jest.fn();

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    private data: unknown;

    constructor(data: unknown, init?: { status?: number }) {
      this.data = data;
      this.status = init?.status || 200;
    }

    static json(data: unknown, init?: { status?: number }) {
      return new MockNextResponse(data, init);
    }

    async json() {
      return this.data;
    }
  }

  return { NextRequest: jest.fn(), NextResponse: MockNextResponse };
});

jest.mock('@/lib/dbConnect', () => jest.fn().mockResolvedValue(undefined));
jest.mock('mongoose', () => ({
  __esModule: true,
  default: {
    Types: {
      ObjectId: {
        createFromTime: jest.fn(() => 'cutoff-object-id'),
      },
    },
  },
}));
jest.mock('@/lib/auth/adminAuth', () => ({ requireAdminAuth: mockRequireAdminAuth }));
jest.mock('@/lib/admin/monthlyRevenue', () => ({
  getMonthlyRevenueSeries: mockGetMonthlyRevenueSeries,
}));
jest.mock('@/lib/models/user', () => ({ __esModule: true, default: {} }));
jest.mock('@/lib/models/Tour', () => ({
  __esModule: true,
  default: { countDocuments: mockTourCountDocuments },
}));
jest.mock('@/lib/models/Booking', () => ({
  __esModule: true,
  default: {
    countDocuments: mockBookingCountDocuments,
    distinct: mockBookingDistinct,
    aggregate: mockBookingAggregate,
    find: mockBookingFind,
  },
}));

describe('GET /api/admin/dashboard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAdminAuth.mockResolvedValue({ userId: 'main-admin', role: 'admin', permissions: ['manageDashboard', 'manageBookings', 'manageReports'] });
    mockTourCountDocuments.mockResolvedValue(12);
    mockBookingCountDocuments.mockResolvedValue(20);
    mockBookingDistinct.mockResolvedValue(['user-1', 'user-2']);
    mockBookingAggregate.mockResolvedValue([{ _id: null, totalRevenue: 900 }]);
    mockGetMonthlyRevenueSeries.mockResolvedValue([
      { name: 'Jun 2026', revenue: 400 },
      { name: 'Jul 2026', revenue: 500 },
    ]);

    const recentQuery = {
      sort: jest.fn(),
      limit: jest.fn(),
      populate: jest.fn(),
      lean: jest.fn(),
    };
    recentQuery.sort.mockReturnValue(recentQuery);
    recentQuery.limit.mockReturnValue(recentQuery);
    recentQuery.populate.mockReturnValue(recentQuery);
    recentQuery.lean.mockResolvedValue([
      { _id: 'b1', tour: { title: 'Nile Cruise' }, user: { firstName: 'Amira', lastName: 'Hassan', email: 'amira@example.test' } },
      { _id: 'b2', tour: { title: 'Desert Safari' }, user: { email: 'omar@example.test' } },
    ]);
    mockBookingFind.mockReturnValue(recentQuery);
  });

  it('returns chart data in the primary response so first paint needs one request', async () => {
    const { GET } = await import('@/app/api/admin/dashboard/route');
    const request = { url: 'https://dashboard2.egypt-excursionsonline.com/api/admin/dashboard' } as never;
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mockRequireAdminAuth).toHaveBeenCalledWith(request, {
      permissions: ['manageDashboard'],
      requireAll: false,
    });
    expect(mockGetMonthlyRevenueSeries).toHaveBeenCalledTimes(1);
    expect(body.success).toBe(true);
    expect(body.data.monthlyRevenue).toEqual([
      { name: 'Jun 2026', revenue: 400 },
      { name: 'Jul 2026', revenue: 500 },
    ]);
  });

  const seenWith = async (permissions: string[], role = 'support') => {
    mockRequireAdminAuth.mockResolvedValue({ userId: 'x', role, permissions });
    const { GET } = await import('@/app/api/admin/dashboard/route');
    return (await (await GET({ url: 'https://dashboard2.egypt-excursionsonline.com/api/admin/dashboard' } as never)).json()).data;
  };
  const lines = (data: { recentActivities: { text: string }[] }) => data.recentActivities.map(({ text }) => text);

  it('shows a colleague with the front page only neither guests nor money', async () => {
    const data = await seenWith(['manageDashboard']);
    expect(lines(data)).toEqual(['New booking for "Nile Cruise"', 'New booking for "Desert Safari"']);
    expect(data).toMatchObject({ totalBookings: 20, totalTours: 12, totalUsers: 2 });
    expect(JSON.stringify(data)).not.toMatch(/revenue|900|Amira|example\.test/i);
    // Not read either.
    expect(mockBookingAggregate).not.toHaveBeenCalled();
    expect(mockGetMonthlyRevenueSeries).not.toHaveBeenCalled();
  });

  it('shows guests with the bookings permission, and money with the reports permission', async () => {
    const bookings = await seenWith(['manageDashboard', 'manageBookings']);
    expect(lines(bookings)[0]).toBe('New booking for "Nile Cruise" by Amira Hassan');
    expect(bookings).not.toHaveProperty('totalRevenue');
    const reports = await seenWith(['manageDashboard', 'manageReports']);
    expect(lines(reports)[0]).toBe('New booking for "Nile Cruise"');
    expect(reports).toMatchObject({ totalRevenue: 900, trends: { revenue: expect.anything() }, monthlyRevenue: expect.any(Array) });
  });

  it('never puts a mail address in place of a missing name', async () => {
    const data = await seenWith([], 'super_admin');
    expect(lines(data)).toEqual(['New booking for "Nile Cruise" by Amira Hassan', 'New booking for "Desert Safari"']);
    expect(data.totalRevenue).toBe(900);
  });
});
