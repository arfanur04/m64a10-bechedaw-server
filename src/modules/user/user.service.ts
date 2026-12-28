import mongoose from 'mongoose';
import { AppError } from '../../shared/AppError.js';
import { User, type UserDocument } from './user.model.js';
import { SellerApplication } from '../sellerApplication/sellerApplication.model.js';
import { createNotification, notifyAdmins } from '../notification/notification.service.js';
import { uploadAvatarImage } from '../../config/cloudinary.js';
import type { OnboardingInput, UpdateProfileInput } from './user.validation.js';
// Register the Listing model so `populate('wishlist')` resolves.
import '../listing/listing.model.js';

export async function getProfile(userId: string): Promise<UserDocument> {
  const user = await User.findById(userId).populate('wishlist');
  if (!user) throw AppError.notFound('User not found');
  return user;
}

/** Only whitelisted fields (validation strips role/sellerStatus/isBanned). */
export async function updateProfile(
  userId: string,
  input: UpdateProfileInput,
): Promise<UserDocument> {
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: input },
    { returnDocument: 'after', runValidators: true },
  );
  if (!user) throw AppError.notFound('User not found');
  return user;
}

/**
 * "Sell" onboarding at registration: the account becomes seller + pending and
 * a pending SellerApplication is created so an admin can review it. Until
 * approved they see only the pending status page and seller APIs reject them.
 * This can NEVER grant admin — role input is ignored by validation.
 */
export async function onboardAsSeller(
  user: UserDocument,
  input: OnboardingInput,
): Promise<UserDocument> {
  if (user.role === 'admin') return user;
  if (input.businessName !== undefined) user.businessName = input.businessName;
  if (input.businessDescription !== undefined) user.businessDescription = input.businessDescription;
  if (input.phone !== undefined) user.phone = input.phone;
  if (input.address !== undefined) user.address = input.address;

  if (user.sellerStatus !== 'approved') {
    const existingPending = await SellerApplication.findOne({
      userId: user.id,
      status: 'pending',
      deletedAt: { $exists: false },
    });
    if (!existingPending) {
      const businessName = input.businessName ?? user.businessName ?? user.name;
      await SellerApplication.create({
        userId: user.id,
        businessName,
        ...(input.businessDescription ?? user.businessDescription
          ? { businessDescription: input.businessDescription ?? user.businessDescription }
          : {}),
        status: 'pending',
        source: 'register',
      });
      await createNotification({
        userId: user.id,
        type: 'system',
        message: 'Your seller application was submitted and is pending admin review.',
        link: '/dashboard/seller',
      });
      await notifyAdmins({
        type: 'system',
        message: `New seller application from ${user.name} (${businessName}) is pending review.`,
        link: '/dashboard/admin/sellers',
      });
    }
    user.role = 'seller';
    user.sellerStatus = 'pending';
  }
  await user.save();
  return user;
}

/**
 * Upload a profile avatar to Cloudinary and store only the short URL.
 * (Storing base64 data URLs in user.image bloats every JWT issued for the
 * user and trips 431 header-size errors on all authenticated API calls.)
 */
export async function uploadAvatar(userId: string, file: Express.Multer.File): Promise<UserDocument> {
  const uploaded = await uploadAvatarImage(file.buffer);
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { profileImage: uploaded.secureUrl } },
    { returnDocument: 'after' },
  );
  if (!user) throw AppError.notFound('User not found');
  return user;
}

async function requireWishlistUser(userId: string) {
  const user = await User.findById(userId).select('role');
  if (!user) throw AppError.notFound('User not found');
  if (user.role === 'admin') throw AppError.forbidden('Admins cannot use the wishlist');
  return user;
}

export async function addToWishlist(userId: string, listingId: string): Promise<UserDocument> {
  if (!mongoose.Types.ObjectId.isValid(listingId)) throw AppError.badRequest('Invalid listing id');
  await requireWishlistUser(userId);
  const user = await User.findByIdAndUpdate(
    userId,
    { $addToSet: { wishlist: new mongoose.Types.ObjectId(listingId) } },
    { returnDocument: 'after' },
  ).populate('wishlist');
  if (!user) throw AppError.notFound('User not found');
  return user;
}

export async function removeFromWishlist(userId: string, listingId: string): Promise<UserDocument> {
  await requireWishlistUser(userId);
  const user = await User.findByIdAndUpdate(
    userId,
    { $pull: { wishlist: listingId } },
    { returnDocument: 'after' },
  ).populate('wishlist');
  if (!user) throw AppError.notFound('User not found');
  return user;
}
