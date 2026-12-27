import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import User from '@/lib/models/user';
import Booking from '@/lib/models/Booking';
import { requireAdminAuth } from '@/lib/auth/adminAuth';

export async function GET(request: NextRequest) {
  const auth = await requireAdminAuth(request, { permissions: ['manageUsers'] });
  if (auth instanceof NextResponse) {
    return auth;
  }

  await dbConnect();
  try {
    const users = await User.find({}).select('name firstName lastName email createdAt authProvider phone isActive deactivatedAt role emailVerified isGuestProfile').sort({ createdAt: -1 }).lean();

    // One grouped read; this used to be one query per person.
    const counts = await Booking.aggregate<{ _id: unknown; count: number }>([
      { $match: { user: { $in: users.map((user) => user._id) } } },
      { $group: { _id: '$user', count: { $sum: 1 } } },
    ]);
    const countByUser = new Map(counts.map((row) => [String(row._id), row.count]));
    const usersWithBookingCounts = users.map((user) => ({
      ...user,
      bookingCount: countByUser.get(String(user._id)) ?? 0,
    }));

    return NextResponse.json(usersWithBookingCounts);
  } catch (error) {
    console.error('Failed to fetch users:', error);
    return NextResponse.json(
      { message: 'Failed to fetch users' },
      { status: 500 },
    );
  }
}
