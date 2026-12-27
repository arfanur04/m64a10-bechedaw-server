import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError } from '../shared/AppError.js';

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const DOCUMENT_MIME = [...IMAGE_MIME, 'application/pdf'];

const guard =
  (mimeTypes: string[], maxFiles?: number) =>
  (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback): void => {
    if (!mimeTypes.includes(file.mimetype)) {
      cb(new AppError(400, `Unsupported file type: ${file.mimetype}`));
      return;
    }
    void maxFiles;
    cb(null, true);
  };

const wrap =
  (mw: ReturnType<multer.Multer['single']>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    mw(req, res, (err: unknown) => {
      if (err) {
        next(
          err instanceof multer.MulterError
            ? AppError.badRequest(`Upload error: ${err.message}`)
            : err,
        );
        return;
      }
      next();
    });
  };

/** Listing photos: up to 5 images, 5 MB each, jpeg/png/webp (memory storage → Cloudinary). */
export const uploadListingImages = wrap(
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_SIZE, files: 5 },
    fileFilter: guard(IMAGE_MIME, 5),
  }).array('images', 5),
);

/** Profile avatar: single image, public delivery (stored as a short URL, never a data URL). */
export const uploadAvatar = wrap(
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_SIZE, files: 1 },
    fileFilter: guard(IMAGE_MIME, 1),
  }).single('avatar'),
);

/** Category image: single image, public delivery. */
export const uploadCategoryImage = wrap(
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_SIZE, files: 1 },
    fileFilter: guard(IMAGE_MIME, 1),
  }).single('imageFile'),
);

/** NID document: single image or PDF, private delivery only. */
export const uploadNidDocument = wrap(
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_SIZE, files: 1 },
    fileFilter: guard(DOCUMENT_MIME, 1),
  }).single('nid'),
);
