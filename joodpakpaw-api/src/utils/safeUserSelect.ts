/**
 * Shared Prisma `select` projections for User relations so sensitive fields
 * (password, otp, otpExpiredAt, resetPasswordToken, resetPasswordExpiredAt)
 * are never loaded or leaked via nested `include` queries.
 */

export const SAFE_USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  visibleName: true,
  avatar: true,
  phone: true,
  isVerified: true,
  isBecomeToHost: true,
  isVerifiedHost: true,
  isBannedReview: true,
  isBannedAllProperties: true,
  bannedAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

export const PUBLIC_USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  visibleName: true,
  avatar: true,
  isVerified: true,
  isBecomeToHost: true,
  isVerifiedHost: true,
  isBannedReview: true,
  isBannedAllProperties: true,
  bannedAt: true,
  createdAt: true,
  deletedAt: true,
} as const;
