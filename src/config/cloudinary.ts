import { v2 as cloudinary } from 'cloudinary';
import { env } from './env.js';
import { AppError } from '../shared/AppError.js';

export const isCloudinaryConfigured = (): boolean =>
  Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export interface UploadedAsset {
  secureUrl: string;
  publicId: string;
}

const uploadStream = (
  buffer: Buffer,
  folder: string,
  resourceType: 'image' | 'raw',
  type: 'upload' | 'authenticated',
): Promise<UploadedAsset> =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: resourceType, type },
      (err, result) => {
        if (err || !result) {
          reject(new AppError(502, 'Image upload failed'));
          return;
        }
        resolve({ secureUrl: result.secure_url, publicId: result.public_id });
      },
    );
    stream.end(buffer);
  });

/** Public listing image. */
export async function uploadImage(buffer: Buffer): Promise<UploadedAsset> {
  if (!isCloudinaryConfigured()) throw new AppError(500, 'Cloudinary is not configured');
  return uploadStream(buffer, 'bechedaw/listings', 'image', 'upload');
}

/** Private NID document: authenticated delivery, raw resource — never public. */
export async function uploadPrivateDocument(buffer: Buffer): Promise<UploadedAsset> {
  if (!isCloudinaryConfigured()) throw new AppError(500, 'Cloudinary is not configured');
  return uploadStream(buffer, 'bechedaw/nid', 'raw', 'authenticated');
}

/** Profile avatar: public delivery (stored as a short URL — never embed base64 in user docs/JWTs). */
export async function uploadAvatarImage(buffer: Buffer): Promise<UploadedAsset> {
  if (!isCloudinaryConfigured()) throw new AppError(500, 'Cloudinary is not configured');
  return uploadStream(buffer, 'bechedaw/avatars', 'image', 'upload');
}

/** Signed delivery URL for a private document (minted only after API-side authorization). */
export function signedPrivateDocumentUrl(publicId: string): string {
  return cloudinary.url(publicId, {
    resource_type: 'raw',
    type: 'authenticated',
    secure: true,
    sign_url: true,
  });
}

export { cloudinary };
