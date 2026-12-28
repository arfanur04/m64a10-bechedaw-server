import mongoose from 'mongoose';
import { AppError } from '../../shared/AppError.js';
import { buildMeta, parsePagination, type PaginationMeta } from '../../shared/pagination.js';
import { createNotification } from '../notification/notification.service.js';
import { Order } from '../order/order.model.js';
import { Listing } from '../listing/listing.model.js';
import { Review, type ReviewDocument } from './review.model.js';

/** Quoted product title for notification messages, with a generic fallback. */
async function reviewProductLabel(review: ReviewDocument): Promise<string> {
  const listing = await Listing.findById(review.listingId).select('title').lean();
  return listing?.title ? `"${listing.title}"` : 'a product';
}
import type { CreateReviewInput, UpdateReviewInput } from './review.validation.js';

/** One review per delivered order, by that order's buyer only. */
export async function createReview(
  buyerId: string,
  input: CreateReviewInput,
): Promise<ReviewDocument> {
  if (!mongoose.Types.ObjectId.isValid(input.orderId)) {
    throw AppError.notFound('Order not found');
  }
  const order = await Order.findById(input.orderId);
  if (!order) throw AppError.notFound('Order not found');
  if (order.buyerId !== buyerId) {
    throw AppError.forbidden('Only the buyer of this order can review it');
  }
  if (order.status !== 'delivered') {
    throw AppError.badRequest('Only delivered orders can be reviewed');
  }
  const existing = await Review.findOne({ orderId: order._id });
  if (existing) throw AppError.conflict('This order has already been reviewed');

  const review = await Review.create({
    orderId: order._id,
    reviewerId: buyerId,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating: input.rating,
    ...(input.comment ? { comment: input.comment } : {}),
  });

  await createNotification({
    userId: order.sellerId,
    type: 'review',
    message: `You received a ${input.rating}-star review.`,
    link: `/orders/${order.id}`,
  });

  return review;
}

/** The signed-in buyer's own reviews (listing title populated), newest first. */
export async function listMyReviews(reviewerId: string): Promise<ReviewDocument[]> {
  return Review.find({ reviewerId })
    .populate('listingId', 'title')
    .sort({ createdAt: -1 });
}

export async function listReviewsForSeller(
  sellerId: string,
  query: Record<string, unknown>,
): Promise<{ data: ReviewDocument[]; meta: PaginationMeta; averageRating: number }> {
  const { page, limit, skip } = parsePagination(query);
  const [data, total, agg] = await Promise.all([
    Review.find({ sellerId })
      .populate('reviewerId', 'name profileImage')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Review.countDocuments({ sellerId }),
    Review.aggregate<{ avg: number | null }>([
      { $match: { sellerId } },
      { $group: { _id: null, avg: { $avg: '$rating' } } },
    ]),
  ]);
  const averageRating = agg[0]?.avg ? Math.round(agg[0].avg * 10) / 10 : 0;
  return { data, meta: buildMeta(total, { page, limit, skip }), averageRating };
}

/** Public testimonials: recent positive reviews. */
export async function listTestimonials(limit = 8): Promise<ReviewDocument[]> {
  return Review.find({ rating: { $gte: 4 } })
    .populate('reviewerId', 'name profileImage')
    .populate('listingId', 'title')
    .sort({ createdAt: -1 })
    .limit(limit);
}

/** The buyer edits their own review (rating/comment); seller/admin cannot. */
export async function updateReview(
  id: string,
  requesterId: string,
  input: UpdateReviewInput,
): Promise<ReviewDocument> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Review not found');
  const review = await Review.findById(id);
  if (!review) throw AppError.notFound('Review not found');
  if (review.reviewerId !== requesterId) {
    throw AppError.forbidden('You do not own this review');
  }
  const changed =
    (input.rating !== undefined && input.rating !== review.rating) ||
    (input.comment !== undefined && (input.comment || undefined) !== (review.comment || undefined));
  if (input.rating !== undefined) review.rating = input.rating;
  if (input.comment !== undefined) review.comment = input.comment || undefined;
  await review.save();

  if (changed) {
    await createNotification({
      userId: review.sellerId,
      type: 'review',
      message: `The buyer edited their review for ${await reviewProductLabel(review)} to ${review.rating} stars.`,
      link: `/orders/${review.orderId}`,
    });
  }
  return review;
}

export async function deleteReview(
  id: string,
  requesterId: string,
  isAdmin = false,
): Promise<void> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Review not found');
  const review = await Review.findById(id);
  if (!review) throw AppError.notFound('Review not found');
  if (!isAdmin && review.reviewerId !== requesterId) {
    throw AppError.forbidden('You do not own this review');
  }
  const sellerId = review.sellerId;
  const productLabel = await reviewProductLabel(review);
  await review.deleteOne();

  // The buyer removing their own review is news for the seller; an admin
  // removal is not a buyer action, so it stays silent.
  if (!isAdmin) {
    await createNotification({
      userId: sellerId,
      type: 'review',
      message: `The buyer deleted their review for ${productLabel}.`,
      link: `/orders/${review.orderId}`,
    });
  }
}
