import mongoose from 'mongoose';
import { uploadPrivateDocument } from '../../config/cloudinary.js';
import { AppError } from '../../shared/AppError.js';
import { User } from '../user/user.model.js';
import { createNotification } from '../notification/notification.service.js';
import {
  SellerApplication,
  type SellerApplicationDocument,
} from './sellerApplication.model.js';
import type { CreateSellerApplicationInput } from './sellerApplication.validation.js';

export async function applyForSeller(
  userId: string,
  input: CreateSellerApplicationInput,
  nidFile?: Express.Multer.File,
): Promise<SellerApplicationDocument> {
  const existingPending = await SellerApplication.findOne({ userId, status: 'pending' });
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
  });

  // Applying moves the account to seller + pending (never admin).
  await User.findByIdAndUpdate(userId, {
    $set: {
      role: 'seller',
      sellerStatus: 'pending',
      businessName: input.businessName,
      ...(input.businessDescription
        ? { businessDescription: input.businessDescription }
        : {}),
    },
  });

  return application;
}

export async function listMine(userId: string): Promise<SellerApplicationDocument[]> {
  return SellerApplication.find({ userId }).sort({ createdAt: -1 });
}

export async function getApplication(
  id: string,
  requester: { id: string; role: string },
): Promise<SellerApplicationDocument> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Application not found');
  const application = await SellerApplication.findById(id);
  if (!application) throw AppError.notFound('Application not found');
  if (requester.role !== 'admin' && application.userId !== requester.id) {
    throw AppError.forbidden('You do not own this application');
  }
  return application;
}

export async function listApplications(
  status?: 'pending' | 'approved' | 'rejected',
): Promise<SellerApplicationDocument[]> {
  const filter = status ? { status } : {};
  return SellerApplication.find(filter).sort({ createdAt: -1 });
}

/** Admin decision: updates the application + the user's sellerStatus, notifies the user. */
export async function reviewApplication(
  id: string,
  decision: 'approved' | 'rejected',
  reviewedBy: string,
): Promise<SellerApplicationDocument> {
  const application = await SellerApplication.findById(id);
  if (!application) throw AppError.notFound('Application not found');
  if (application.status !== 'pending') {
    throw AppError.badRequest('Application has already been reviewed');
  }
  application.status = decision;
  application.reviewedBy = reviewedBy;
  application.reviewedAt = new Date();
  await application.save();

  await User.findByIdAndUpdate(application.userId, {
    $set: {
      role: 'seller',
      sellerStatus: decision,
      businessName: application.businessName,
      ...(application.businessDescription
        ? { businessDescription: application.businessDescription }
        : {}),
    },
  });

  await createNotification({
    userId: application.userId,
    type: 'application_decision',
    message:
      decision === 'approved'
        ? 'Your seller application was approved. You can now list items for sale.'
        : 'Your seller application was rejected.',
    link: '/profile?tab=applications',
  });

  return application;
}
