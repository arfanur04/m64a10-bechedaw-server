import { Listing } from '../listing/listing.model.js';
import { Order } from '../order/order.model.js';
import { Payment } from '../payment/payment.model.js';
import { Review } from '../review/review.model.js';
import { SellerApplication } from '../sellerApplication/sellerApplication.model.js';
import { User } from '../user/user.model.js';
import type { MonthlyTrendPoint } from './analytics.model.js';

const monthExpr = '$createdAt';
const monthFormat = '%Y-%m';

/** Paid-order revenue grouped by month (`YYYY-MM`). */
async function monthlyRevenue(match: Record<string, unknown>): Promise<MonthlyTrendPoint[]> {
  return Order.aggregate<MonthlyTrendPoint>([
    { $match: { ...match, paymentStatus: 'paid' } },
    {
      $group: {
        _id: { $dateToString: { format: monthFormat, date: monthExpr } },
        revenue: { $sum: '$amount' },
        count: { $sum: 1 },
      },
    },
    { $project: { _id: 0, month: '$_id', revenue: 1, count: 1 } },
    { $sort: { month: 1 } },
  ]);
}

async function monthlyCount(
  model: typeof Order | typeof Listing,
  match: Record<string, unknown>,
  dateField = 'createdAt',
): Promise<MonthlyTrendPoint[]> {
  return model.aggregate<MonthlyTrendPoint>([
    { $match: match },
    {
      $group: {
        _id: { $dateToString: { format: monthFormat, date: `$${dateField}` } },
        count: { $sum: 1 },
      },
    },
    { $project: { _id: 0, month: '$_id', count: 1 } },
    { $sort: { month: 1 } },
  ]);
}

// ------------------------------------------------------------------ buyer

export async function getBuyerAnalytics(userId: string) {
  const [byStatus, revenue, trend, reviewsGiven, me] = await Promise.all([
    Order.aggregate([
      { $match: { buyerId: userId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]),
    Order.aggregate<{ total: number }>([
      { $match: { buyerId: userId, paymentStatus: 'paid' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
      { $project: { _id: 0, total: 1 } },
    ]),
    monthlyCount(Order, { buyerId: userId }),
    Review.countDocuments({ reviewerId: userId }),
    // Count only wishlist entries whose listing still exists (not soft-deleted),
    // matching what the wishlist page can actually show.
    User.findById(userId)
      .select('wishlist')
      .populate({ path: 'wishlist', match: { isDeleted: false }, select: '_id' }),
  ]);
  return {
    totalSpent: revenue[0]?.total ?? 0,
    ordersByStatus: byStatus,
    monthlyOrders: trend,
    reviewsGiven,
    wishlistCount: me?.wishlist.length ?? 0,
  };
}

// ----------------------------------------------------------------- seller

export async function getSellerAnalytics(sellerId: string, topStatus?: string) {
  const [byStatus, viewsAgg, revenue, monthly, topListings, ratingAgg, categories, ordersByStatus] =
    await Promise.all([
      Listing.aggregate([
        { $match: { sellerId, isDeleted: false } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $project: { _id: 0, status: '$_id', count: 1 } },
      ]),
      Listing.aggregate<{ views: number }>([
        { $match: { sellerId, isDeleted: false } },
        { $group: { _id: null, views: { $sum: '$views' } } },
        { $project: { _id: 0, views: 1 } },
      ]),
      Order.aggregate<{ revenue: number; sales: number }>([
        { $match: { sellerId, paymentStatus: 'paid' } },
        { $group: { _id: null, revenue: { $sum: '$amount' }, sales: { $sum: 1 } } },
        { $project: { _id: 0, revenue: 1, sales: 1 } },
      ]),
      monthlyRevenue({ sellerId }),
      Listing.aggregate([
        {
          $match: {
            sellerId,
            isDeleted: false,
            ...(topStatus === 'active' ? { status: 'active' } : {}),
          },
        },
        { $sort: { views: -1 } },
        { $limit: 5 },
        { $project: { _id: 1, title: 1, price: 1, views: 1, status: 1 } },
      ]),
      Review.aggregate<{ avg: number }>([
        { $match: { sellerId } },
        { $group: { _id: null, avg: { $avg: '$rating' } } },
        { $project: { _id: 0, avg: 1 } },
      ]),
      Listing.aggregate([
        { $match: { sellerId, isDeleted: false } },
        { $group: { _id: '$categoryId', count: { $sum: 1 } } },
        { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'category' } },
        { $unwind: '$category' },
        { $project: { _id: 0, category: '$category.name', count: 1 } },
        { $sort: { count: -1 } },
        { $limit: 5 },
      ]),
      Order.aggregate([
        { $match: { sellerId } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $project: { _id: 0, status: '$_id', count: 1 } },
      ]),
    ]);
  return {
    listingsByStatus: byStatus,
    totalViews: viewsAgg[0]?.views ?? 0,
    totalRevenue: revenue[0]?.revenue ?? 0,
    totalSales: revenue[0]?.sales ?? 0,
    ordersByStatus,
    monthlyRevenue: monthly,
    topListings: topListings,
    averageRating: ratingAgg[0]?.avg ? Math.round(ratingAgg[0].avg * 10) / 10 : 0,
    popularCategories: categories,
  };
}

// ------------------------------------------------------------------ admin

export async function getAdminAnalytics() {
  const [
    usersByRole,
    listingsByStatus,
    ordersByStatus,
    revenueAgg,
    revenueMonthly,
    ordersMonthly,
    listingsMonthly,
    applicationsByStatus,
    approvalTrend,
    popularCategories,
    paymentTotals,
    ordersByCategoryAgg,
  ] = await Promise.all([
    User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } },
      { $project: { _id: 0, role: '$_id', count: 1 } },
    ]),
    Listing.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]),
    Order.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]),
    Order.aggregate<{ revenue: number }>([
      { $match: { paymentStatus: 'paid' } },
      { $group: { _id: null, revenue: { $sum: '$amount' } } },
      { $project: { _id: 0, revenue: 1 } },
    ]),
    monthlyRevenue({}),
    monthlyCount(Order, {}),
    monthlyCount(Listing, { isDeleted: false }),
    SellerApplication.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]),
    SellerApplication.aggregate<MonthlyTrendPoint>([
      { $match: { status: 'approved', reviewedAt: { $ne: null } } },
      {
        $group: {
          _id: { $dateToString: { format: monthFormat, date: '$reviewedAt' } },
          count: { $sum: 1 },
        },
      },
      { $project: { _id: 0, month: '$_id', count: 1 } },
      { $sort: { month: 1 } },
    ]),
    Listing.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$categoryId', listings: { $sum: 1 }, views: { $sum: '$views' } } },
      { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'category' } },
      { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, categoryId: '$_id', category: '$category.name', listings: 1, views: 1 } },
      { $sort: { listings: -1 } },
      { $limit: 5 },
    ]),
    Payment.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
      { $project: { _id: 0, status: '$_id', count: 1, amount: 1 } },
    ]),
    // Per-category order counts by status, from the listing snapshot stored
    // on each order (the client must not reuse the global ordersByStatus).
    Order.aggregate<{ categoryId: string | null; status: string; count: number }>([
      {
        $group: {
          _id: { categoryId: '$listingSnapshot.categoryId', status: '$status' },
          count: { $sum: 1 },
        },
      },
      { $project: { _id: 0, categoryId: '$_id.categoryId', status: '$_id.status', count: 1 } },
    ]),
  ]);

  const ordersByCategory = new Map<string, Array<{ status: string; count: number }>>();
  for (const row of ordersByCategoryAgg) {
    if (!row.categoryId) continue;
    const rows = ordersByCategory.get(String(row.categoryId)) ?? [];
    rows.push({ status: row.status, count: row.count });
    ordersByCategory.set(String(row.categoryId), rows);
  }
  const popularCategoriesWithOrders = popularCategories.map(
    (c: { categoryId?: unknown; category: string | null; listings: number; views: number }) => ({
      ...c,
      ordersByStatus: ordersByCategory.get(c.categoryId ? String(c.categoryId) : '') ?? [],
    }),
  );

  const totalUsers = usersByRole.reduce((s: number, r: { count: number }) => s + r.count, 0);

  return {
    totalUsers,
    usersByRole,
    listingsByStatus,
    ordersByStatus,
    totalRevenue: revenueAgg[0]?.revenue ?? 0,
    monthlyRevenue: revenueMonthly,
    monthlyOrders: ordersMonthly,
    monthlyListings: listingsMonthly,
    applicationsByStatus,
    approvalTrend,
    popularCategories: popularCategoriesWithOrders,
    paymentsByStatus: paymentTotals,
  };
}
