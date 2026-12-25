import mongoose, { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export type UserRole = 'admin' | 'user' | 'seller';
export type SellerStatus = 'none' | 'pending' | 'approved' | 'rejected';

export interface IUser {
  /** Better Auth user id, when it differs from the Mongo `_id`. */
  authId?: string;
  name: string;
  email: string;
  profileImage?: string;
  phone?: string;
  address?: string;
  role: UserRole;
  sellerStatus: SellerStatus;
  businessName?: string;
  businessDescription?: string;
  isBanned: boolean;
  /** Legacy mirrored credential fields. Internal only — never selected or serialized. */
  password?: string;
  passwordText?: string;
  wishlist: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<IUser>;

/**
 * The `users` collection is owned by Better Auth (MongoDB adapter,
 * `modelName: "users"`) in the Next.js app. This server reads role /
 * sellerStatus / isBanned from here — never from the token or request body.
 */
const userSchema = new Schema<IUser>(
  {
    authId: { type: String, unique: true, sparse: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    profileImage: { type: String },
    phone: { type: String, trim: true },
    address: { type: String, trim: true },
    role: { type: String, enum: ['admin', 'user', 'seller'], default: 'user', index: true },
    sellerStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
    },
    businessName: { type: String, trim: true },
    businessDescription: { type: String, trim: true },
    isBanned: { type: Boolean, default: false, index: true },
    // Legacy credential fields mirrored by older clients. select:false keeps them
    // out of every query/populate result; the serialization transform is a backstop.
    password: { type: String, select: false },
    passwordText: { type: String, select: false },
    wishlist: [{ type: Schema.Types.ObjectId, ref: 'Listing' }],
  },
  {
    timestamps: true,
    collection: 'users',
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.password;
        delete ret.passwordText;
        return ret;
      },
    },
    toObject: {
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.password;
        delete ret.passwordText;
        return ret;
      },
    },
  },
);

userSchema.index({ sellerStatus: 1 });

export const User: Model<IUser> =
  (mongoose.models.User as Model<IUser> | undefined) ?? mongoose.model<IUser>('User', userSchema);
