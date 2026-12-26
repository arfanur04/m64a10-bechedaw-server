import mongoose from 'mongoose';
import { signedPrivateDocumentUrl, uploadPrivateDocument } from '../../config/cloudinary.js';
import { AppError } from '../../shared/AppError.js';
import { User } from '../user/user.model.js';
import { Listing } from '../listing/listing.model.js';
import { Order } from '../order/order.model.js';
import { createNotification, notifyAdmins } from '../notification/notification.service.js';
import { SellerApplication, type SellerApplicationDocument } from './sellerApplication.model.js';
import type { CreateSellerApplicationInput } from './sellerApplication.validation.js';

export async function applyForSeller(
  userId: string,
  input: CreateSellerApplicationInput,
  nidFile?: Express.Multer.File,
): Promise<SellerApplicationDocument> {
  const applicant = await User.findById(userId);
  if (!applicant) throw AppError.notFound('User not found');
  if (applicant.role === 'seller' && applicant.sellerStatus === 'approved') {
    throw AppError.conflict('You are already an approved seller');
  }
  const existingPending = await SellerApplication.findOne({ userId, status: 'pending', deletedAt: { $exists: false } });
  if (existingPending) throw AppError.conflict('You already have a pending seller application');

  let nidOrDocument = input.nidOrDocument;
  let nidPublicId: string | undefined;
  if (nidFile) {
    const uploaded = await uploadPrivateDocument(nidFile.buffer);
    nidOrDocument = uploaded.secureUrl;
    nidPublicId = uploaded.publicId;
  }

  const application = await SellerApplication.create({
    userId,
    businessName: input.businessName,
    ...(input.businessDescription ? { businessDescription: input.businessDescription } : {}),
    ...(nidOrDocument ? { nidOrDocument } : {}),
    ...(nidPublicId ? { nidPublicId } : {}),
    status: 'pending',
    source: 'apply',
  });

  // Applying does NOT change the role — only an admin approval promotes to seller.
  await User.findByIdAndUpdate(userId, {
    $set: {
      sellerStatus: 'pending',
      businessName: input.businessName,
      ...(input.businessDescription ? { businessDescription: input.businessDescription } : {}),
    },
  });

  await createNotification({
    userId,
    type: 'system',
    message: 'Your seller application was submitted and is pending admin review.',
    link: '/dashboard/user/become-seller',
  });
  await notifyAdmins({
    type: 'system',
    message: `New seller application from ${applicant.name} (${input.businessName}) is pending review.`,
    link: '/dashboard/admin/sellers',
  });

  return application;
}

/** Extract the Cloudinary public id from a stored delivery URL, if present. */
function publicIdFromUrl(url: string): string | null {
  try {
    const path = new URL(url).pathname;
    const marker = path.includes('/raw/authenticated/')
      ? '/raw/authenticated/'
      : path.includes('/raw/upload/')
        ? '/raw/upload/'
        : null;
    if (!marker) return null;
    const rest = decodeURIComponent(path.slice(path.indexOf(marker) + marker.length)).replace(
      /^v\d+\//,
      '',
    );
    return rest.replace(/\.[a-z0-9]+$/i, '') || null;
  } catch {
    return null;
  }
}

/**
 * Signed view URL for an application's NID document. Only the owner or an
 * admin may mint one (enforced via getApplication); raw stored references
 * are never serialized (see schema transform).
 */
export async function getApplicationNidUrl(
  id: string,
  requester: { id: string; role: string },
): Promise<{ url: string }> {
  const application = await getApplication(id, requester);
  const publicId =
    application.nidPublicId ??
    (application.nidOrDocument ? publicIdFromUrl(application.nidOrDocument) : null);
  if (!publicId) throw AppError.notFound('No NID document uploaded');
  return { url: signedPrivateDocumentUrl(publicId) };
}

export async function listMine(userId: string): Promise<SellerApplicationDocument[]> {
  return SellerApplication.find({ userId, deletedAt: { $exists: false } }).sort({ createdAt: -1 });
}

export async function getApplication(
  id: string,
  requester: { id: string; role: string },
): Promise<SellerApplicationDocument> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Application not found');
  const application = await SellerApplication.findById(id);
  if (!application || application.deletedAt) throw AppError.notFound('Application not found');
  if (requester.role !== 'admin' && application.userId !== requester.id) {
    throw AppError.forbidden('You do not own this application');
  }
  return application;
}

export async function listApplications(
  status?: 'pending' | 'approved' | 'rejected',
): Promise<SellerApplicationDocument[]> {
  const filter: Record<string, unknown> = { deletedAt: { $exists: false } };
  if (status) filter.status = status;
  return SellerApplication.find(filter).sort({ createdAt: -1 });
}

/**
 * Reject/Delete of an approved seller is blocked while paid orders are still
 * open (not delivered, refunded or cancelled), so buyers are never stranded.
 */
async function assertNoOpenPaidOrders(userId: string): Promise<void> {
  const count = await Order.countDocuments({
    sellerId: userId,
    paymentStatus: 'paid',
    status: { $nin: ['delivered', 'refunded', 'cancelled'] },
  });
  if (count > 0) {
    throw AppError.badRequest(
      `Cannot remove seller access: ${count} paid order(s) are not yet delivered or refunded.`,
    );
  }
}

/** Hide a seller's live listings from the marketplace (orders/history untouched). */
async function hideSellerListings(userId: string): Promise<void> {
  await Listing.updateMany(
    { sellerId: userId, status: { $in: ['active', 'pending'] } },
    { $set: { status: 'rejected' } },
  );
}

/**
 * Effective source of an application. Records created before the `source`
 * field existed have none: an NID document means it came through the
 * Become-a-Seller form ('apply'); without one it is treated as a
 * registration ("Sell") application ('register') — never assume 'apply'.
 */
export function applicationSource(application: SellerApplicationDocument): 'register' | 'apply' {
  if (application.source === 'register' || application.source === 'apply') return application.source;
  return application.nidOrDocument || application.nidPublicId ? 'apply' : 'register';
}

/**
 * Admin decision — may change an earlier decision on any non-deleted application.
 * Approve: role=seller + sellerStatus=approved. Reject: role=user + sellerStatus=rejected
 * (application kept). Pending (reopen): clears the review stamps, sellerStatus=pending,
 * role=seller only for register-source applications. Re-approving never auto-restores
 * hidden listings.
 */
export async function reviewApplication(
  id: string,
  decision: 'approved' | 'rejected' | 'pending',
  reviewedBy: string,
): Promise<SellerApplicationDocument> {
  const application = await SellerApplication.findById(id);
  if (!application || application.deletedAt) throw AppError.notFound('Application not found');

  const wasApproved = application.status === 'approved';
  // Reopening an old application is blocked when the user already has another
  // pending or approved application.
  if (decision === 'pending') {
    const other = await SellerApplication.countDocuments({
      userId: application.userId,
      _id: { $ne: application._id },
      status: { $in: ['pending', 'approved'] },
      deletedAt: { $exists: false },
    });
    if (other > 0) {
      throw AppError.conflict('User already has another pending or approved application');
    }
  }
  // Any move away from approved removes seller access: same open-orders block as reject.
  if (wasApproved && decision !== 'approved') await assertNoOpenPaidOrders(application.userId);

  if (decision === 'pending') {
    application.status = 'pending';
    application.reviewedBy = undefined;
    application.reviewedAt = undefined;
    await application.save();

    const role = applicationSource(application) === 'register' ? 'seller' : 'user';
    await User.findByIdAndUpdate(application.userId, {
      $set: { role, sellerStatus: 'pending' },
    });
    if (wasApproved) await hideSellerListings(application.userId);

    await createNotification({
      userId: application.userId,
      type: 'application_decision',
      message: 'Your seller application was reopened and is pending review.',
      link: role === 'seller' ? '/dashboard/seller' : '/dashboard/user/become-seller',
    });
    return application;
  }

  application.status = decision;
  application.reviewedBy = reviewedBy;
  application.reviewedAt = new Date();
  await application.save();

  if (decision === 'approved') {
    await User.findByIdAndUpdate(application.userId, {
      $set: {
        role: 'seller',
        sellerStatus: 'approved',
        businessName: application.businessName,
        ...(application.businessDescription
          ? { businessDescription: application.businessDescription }
          : {}),
      },
    });
  } else {
    await User.findByIdAndUpdate(application.userId, {
      $set: { role: 'user', sellerStatus: 'rejected' },
    });
    if (wasApproved) await hideSellerListings(application.userId);
  }

  await createNotification({
    userId: application.userId,
    type: 'application_decision',
    message:
      decision === 'approved'
        ? 'Your seller application was approved. You can now list items for sale.'
        : 'Your seller application was rejected.',
    link: decision === 'approved' ? '/dashboard/seller' : '/dashboard/user/become-seller',
  });

  return application;
}

/**
 * Owner cancels their pending application: soft-delete + back to plain buyer.
 * Decided (approved/rejected) applications cannot be cancelled by the owner.
 */
export async function cancelApplication(
  id: string,
  userId: string,
): Promise<SellerApplicationDocument> {
  const application = await SellerApplication.findById(id);
  if (!application || application.deletedAt) throw AppError.notFound('Application not found');
  if (application.userId !== userId) throw AppError.forbidden('You do not own this application');
  if (application.status !== 'pending') {
    throw AppError.conflict('Only a pending application can be cancelled');
  }

  application.deletedAt = new Date();
  application.deletedBy = userId;
  await application.save();

  await User.findByIdAndUpdate(userId, { $set: { role: 'user', sellerStatus: 'none' } });
  return application;
}

/**
 * Soft-delete an application (record kept, hidden from all lists):
 * user becomes a normal buyer (role=user, sellerStatus cleared) and can apply again.
 */
export async function deleteApplication(
  id: string,
  deletedBy: string,
): Promise<SellerApplicationDocument> {
  const application = await SellerApplication.findById(id);
  if (!application || application.deletedAt) throw AppError.notFound('Application not found');

  const wasApproved = application.status === 'approved';
  if (wasApproved) await assertNoOpenPaidOrders(application.userId);

  application.deletedAt = new Date();
  application.deletedBy = deletedBy;
  await application.save();

  await User.findByIdAndUpdate(application.userId, {
    $set: { role: 'user', sellerStatus: 'none' },
  });
  if (wasApproved) await hideSellerListings(application.userId);

  await createNotification({
    userId: application.userId,
    type: 'application_decision',
    message:
      'Your seller application was deleted by an admin. You are a buyer again and can apply to sell later.',
    link: '/dashboard/user/become-seller',
  });

  return application;
}
