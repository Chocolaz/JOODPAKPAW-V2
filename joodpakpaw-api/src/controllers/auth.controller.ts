import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { prisma } from '../database/prisma';
import { config } from '../config/env';
import { AppError, FieldValidationError } from '../middlewares/errorHandler';
import { UserRoleInfo } from '../middlewares/auth.middleware';
import {
  uploadImageAsWebp,
  deleteObjectFromS3,
  isAllowedClientImageUrl,
} from '../services/storage.service';
import { cacheService } from '../services/cache.service';
import { emailService } from '../services/email.service';
import { getAccountAppealCycleStats } from './report.controller';

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production' || config.env === 'production';
}

const REFRESH_COOKIE_NAME = 'joodpakpaw_rt';

function setRefreshCookie(res: Response, token: string): void {
  const isProd = isProductionEnv();
  const maxAgeMs = parseDurationToSeconds(config.jwt.refreshExpiresIn) * 1000;
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/api/v1/auth',
    maxAge: maxAgeMs,
  });
}

function clearRefreshCookie(res: Response): void {
  const isProd = isProductionEnv();
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/api/v1/auth',
  });
}

function extractRefreshCookie(req: Request): string | undefined {
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  const parts = raw.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === REFRESH_COOKIE_NAME) {
      const value = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return undefined;
}

function hashSecretToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const MAX_OTP_FAIL_ATTEMPTS = 5;
const OTP_FAIL_TTL_SECONDS = 15 * 60;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9]{9,15}$/;

function parseDurationToSeconds(duration: string): number {
  const match = /^(\d+)([smhd])$/i.exec(duration.trim());
  if (!match) return 900; // default 15m
  const value = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  switch (unit) {
    case 's':
      return value;
    case 'm':
      return value * 60;
    case 'h':
      return value * 3600;
    case 'd':
      return value * 86400;
    default:
      return 900;
  }
}

function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

function generateRefCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

/**
 * Ensures users.isVerifiedHost stays synced when an approved KYC record exists.
 */
async function resolveVerifiedHostFlag(
  userId: number,
  currentFlag: boolean
): Promise<boolean> {
  if (currentFlag) return true;
  const approvedKyc = await prisma.userVerification.findFirst({
    where: { userId, status: 'approved' },
    select: { id: true },
  });
  if (!approvedKyc) return false;
  await prisma.user.update({
    where: { id: userId },
    data: { isVerifiedHost: true },
  });
  return true;
}

function formatUserRoles(
  userRoles: Array<{ role: { id: number; name: string } }>,
  isBecomeToHost: boolean
): UserRoleInfo[] {
  const roles = userRoles.map((ur) => ({
    id: ur.role.id,
    name: ur.role.name,
  }));
  if (roles.length === 0) {
    roles.push({
      id: isBecomeToHost ? 2 : 1,
      name: isBecomeToHost ? 'host' : 'guest',
    });
  }
  return roles;
}

async function issueTokens(user: {
  id: number;
  email: string;
  isBecomeToHost: boolean;
  userRoles: Array<{ role: { id: number; name: string } }>;
}) {
  const roles = formatUserRoles(user.userRoles, user.isBecomeToHost);
  const primaryRole =
    roles.find((r) => r.name.toLowerCase() === 'admin') ||
    roles.find((r) => r.name.toLowerCase() === 'host') ||
    roles[0];

  const accessPayload = {
    userId: user.id,
    email: user.email,
    roleId: primaryRole.id,
    roleName: primaryRole.name,
    roles,
    type: 'access',
  };

  const jti = crypto.randomUUID();
  const refreshPayload = {
    userId: user.id,
    email: user.email,
    jti,
    type: 'refresh',
  };

  const accessOptions: SignOptions = {
    expiresIn: config.jwt.expiresIn as SignOptions['expiresIn'],
  };

  const refreshOptions: SignOptions = {
    expiresIn: config.jwt.refreshExpiresIn as SignOptions['expiresIn'],
  };

  const accessToken = jwt.sign(accessPayload, config.jwt.secret, accessOptions);
  const refreshToken = jwt.sign(refreshPayload, config.jwt.refreshSecret, refreshOptions);
  const expiresIn = parseDurationToSeconds(config.jwt.expiresIn);
  const refreshExpiresSeconds = parseDurationToSeconds(config.jwt.refreshExpiresIn);

  await cacheService.set(`auth:rt:${jti}`, { userId: user.id }, refreshExpiresSeconds);

  return {
    accessToken,
    refreshToken,
    expiresIn,
    tokenType: 'Bearer',
    roles,
  };
}

/**
 * POST /api/v1/auth/sign-up
 */
export async function signUp(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const {
      email,
      password,
      confirmPassword,
      firstname,
      lastname,
      firstName: bodyFirstName,
      lastName: bodyLastName,
      phone,
    } = req.body || {};

    const resolvedFirstName =
      typeof firstname === 'string' && firstname.trim()
        ? firstname.trim()
        : typeof bodyFirstName === 'string' && bodyFirstName.trim()
        ? bodyFirstName.trim()
        : '';

    const resolvedLastName =
      typeof lastname === 'string' && lastname.trim()
        ? lastname.trim()
        : typeof bodyLastName === 'string' && bodyLastName.trim()
        ? bodyLastName.trim()
        : '';

    const normalizedEmail =
      typeof email === 'string' ? email.trim().toLowerCase() : '';
    const normalizedPhone =
      typeof phone === 'string' ? phone.trim().replace(/[-\s]/g, '') : '';

    const validationErrors: FieldValidationError[] = [];

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      validationErrors.push({
        field: 'email',
        tag: 'email',
        value: String(email ?? ''),
      });
    }

    if (!password || typeof password !== 'string' || password.length < 8) {
      validationErrors.push({
        field: 'password',
        tag: 'min',
        value: '[REDACTED]',
      });
    }

    if (!normalizedPhone || !PHONE_REGEX.test(normalizedPhone)) {
      validationErrors.push({
        field: 'phone',
        tag: 'phone',
        value: String(phone ?? ''),
      });
    }

    if (!resolvedFirstName) {
      validationErrors.push({
        field: 'firstName',
        tag: 'required',
        value: '',
      });
    }

    if (!resolvedLastName) {
      validationErrors.push({
        field: 'lastName',
        tag: 'required',
        value: '',
      });
    }

    if (
      confirmPassword !== undefined &&
      typeof password === 'string' &&
      password !== confirmPassword
    ) {
      validationErrors.push({
        field: 'confirmPassword',
        tag: 'match',
        value: '[REDACTED]',
      });
    }

    if (validationErrors.length > 0) {
      throw new AppError(
        'Validation failed.',
        400,
        'T-2007',
        validationErrors,
        validationErrors
      );
    }

    // Check duplicate email
    const existingEmailUser = await prisma.user.findFirst({
      where: {
        email: {
          equals: normalizedEmail,
          mode: 'insensitive',
        },
      },
    });

    if (existingEmailUser) {
      throw new AppError('Email is already in used.', 409, 'A-3003');
    }

    // Check duplicate phone
    const existingPhoneUser = await prisma.user.findFirst({
      where: {
        phone: normalizedPhone,
      },
    });

    if (existingPhoneUser) {
      throw new AppError('Phone number already exists.', 409, 'A-3004');
    }

    // Ensure default 'guest' role exists
    const guestRole = await prisma.role.upsert({
      where: { name: 'guest' },
      update: {},
      create: {
        name: 'guest',
        label: 'General User / Pet Owner',
        description: 'Guest / Pet Owner role',
      },
    });

    const hashedPassword = await bcrypt.hash(password, 10);
    const otp = generateSixDigitOtp();
    const refCode = generateRefCode();
    const otpExpiredAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    const createdUser = await prisma.user.create({
      data: {
        email: normalizedEmail,
        firstName: resolvedFirstName,
        lastName: resolvedLastName,
        phone: normalizedPhone,
        password: hashedPassword,
        otp,
        otpExpiredAt,
        isVerified: false,
        userRoles: {
          create: {
            roleId: guestRole.id,
          },
        },
      },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    });

    void emailService.sendOtpEmail(createdUser.email, otp, refCode).catch((err) => {
      console.error('[Auth] Failed to send sign-up OTP email:', err);
    });

    const isProd = isProductionEnv();

    res.status(201).json({
      code: 'S-0000',
      message: 'User registered successfully. Please verify OTP.',
      data: {
        id: createdUser.id,
        email: createdUser.email,
        firstName: createdUser.firstName,
        lastName: createdUser.lastName,
        phone: createdUser.phone,
        refCode,
        ...(!isProd ? { otp, debugOtp: otp } : {}),
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/auth/verify-otp
 */
export async function verifyOtp(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, otp } = req.body || {};
    const normalizedEmail =
      typeof email === 'string' ? email.trim().toLowerCase() : '';
    const normalizedOtp = typeof otp === 'string' ? otp.trim() : String(otp ?? '').trim();

    const validationErrors: FieldValidationError[] = [];
    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      validationErrors.push({
        field: 'email',
        tag: 'email',
        value: String(email ?? ''),
      });
    }
    if (!normalizedOtp || normalizedOtp.length !== 6) {
      validationErrors.push({
        field: 'otp',
        tag: 'required',
        value: normalizedOtp,
      });
    }

    if (validationErrors.length > 0) {
      throw new AppError(
        'Validation failed.',
        400,
        'T-2007',
        validationErrors,
        validationErrors
      );
    }

    const user = await prisma.user.findFirst({
      where: {
        email: {
          equals: normalizedEmail,
          mode: 'insensitive',
        },
        deletedAt: null,
      },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError('This email is not registered.', 404, 'DB-1002');
    }

    const otpFailKey = `auth:otp_fail:${normalizedEmail}`;
    const isExpired = Boolean(user.otpExpiredAt && user.otpExpiredAt < new Date());
    const isOtpValid =
      Boolean(user.otp) && !isExpired && timingSafeEqualStr(user.otp!, normalizedOtp);

    if (!isOtpValid) {
      const fails = ((await cacheService.get<number>(otpFailKey)) || 0) + 1;
      if (fails >= MAX_OTP_FAIL_ATTEMPTS) {
        await prisma.user.update({
          where: { id: user.id },
          data: { otp: null, otpExpiredAt: null },
        });
        await cacheService.del(otpFailKey);
        throw new AppError(
          'Too many invalid OTP attempts. Please request a new OTP.',
          429,
          'A-3006'
        );
      }
      await cacheService.set(otpFailKey, fails, OTP_FAIL_TTL_SECONDS);
      throw new AppError('Invalid or expired OTP.', 400, 'A-3006');
    }

    if (user.bannedAt !== null) {
      throw new AppError('User account has been banned.', 403, 'A-3002');
    }

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        otp: null,
        otpExpiredAt: null,
      },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    });

    await cacheService.del(otpFailKey);

    const { accessToken, refreshToken, expiresIn, tokenType, roles } =
      await issueTokens(updatedUser);

    setRefreshCookie(res, refreshToken);

    const userPayload = {
      id: updatedUser.id,
      email: updatedUser.email,
      firstName: updatedUser.firstName || '',
      lastName: updatedUser.lastName || '',
      visibleName: updatedUser.visibleName || '',
      avatar: updatedUser.avatar || '',
      isVerifiedHost: updatedUser.isVerifiedHost,
      role: roles,
    };

    res.status(200).json({
      code: 'S-0000',
      message: 'OTP verified successfully',
      data: {
        accessToken,
        refreshToken,
        tokenType,
        expiresIn,
        user: userPayload,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/auth/resend-otp
 */
export async function resendOtp(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email } = req.body || {};
    const normalizedEmail =
      typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      const errors: FieldValidationError[] = [
        { field: 'email', tag: 'email', value: String(email ?? '') },
      ];
      throw new AppError('Validation failed.', 400, 'T-2007', errors, errors);
    }

    const user = await prisma.user.findFirst({
      where: {
        email: {
          equals: normalizedEmail,
          mode: 'insensitive',
        },
        deletedAt: null,
      },
    });

    if (!user) {
      throw new AppError('This email is not registered.', 404, 'DB-1002');
    }

    if (user.isVerified) {
      throw new AppError(
        'Email is already verified. Please sign in instead.',
        400,
        'A-3008'
      );
    }

    const otp = generateSixDigitOtp();
    const refCode = generateRefCode();
    const otpExpiredAt = new Date(Date.now() + 15 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        otp,
        otpExpiredAt,
      },
    });

    await cacheService.del(`auth:otp_fail:${normalizedEmail}`);

    void emailService.sendOtpEmail(user.email, otp, refCode).catch((err) => {
      console.error('[Auth] Failed to send resend OTP email:', err);
    });

    const isProd = isProductionEnv();

    res.status(200).json({
      code: 'S-0000',
      message: 'OTP resent successfully',
      data: {
        refCode,
        ...(!isProd ? { otp, debugOtp: otp } : {}),
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/auth/sign-in
 */
export async function signIn(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail =
      typeof email === 'string' ? email.trim().toLowerCase() : '';

    const validationErrors: FieldValidationError[] = [];
    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      validationErrors.push({
        field: 'email',
        tag: 'email',
        value: String(email ?? ''),
      });
    }
    if (!password || typeof password !== 'string') {
      validationErrors.push({
        field: 'password',
        tag: 'required',
        value: '',
      });
    }

    if (validationErrors.length > 0) {
      throw new AppError(
        'Validation failed.',
        400,
        'T-2007',
        validationErrors,
        validationErrors
      );
    }

    const user = await prisma.user.findFirst({
      where: {
        email: {
          equals: normalizedEmail,
          mode: 'insensitive',
        },
        deletedAt: null,
      },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError('Invalid email or password.', 401, 'A-3001');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new AppError('Invalid email or password.', 401, 'A-3001');
    }

    if (user.bannedAt !== null) {
      throw new AppError('User account has been banned.', 403, 'A-3002');
    }

    if (!user.isVerified) {
      throw new AppError(
        'Email not verified. Please verify your email with OTP first.',
        403,
        'A-3006',
        { email: user.email }
      );
    }

    // Touch user updated_at to reflect recent sign-in
    await prisma.user.update({
      where: { id: user.id },
      data: { updatedAt: new Date() },
    });

    const isVerifiedHost = await resolveVerifiedHostFlag(
      user.id,
      user.isVerifiedHost
    );

    const { accessToken, refreshToken, expiresIn, tokenType, roles } =
      await issueTokens(user);

    setRefreshCookie(res, refreshToken);

    const userPayload = {
      id: user.id,
      email: user.email,
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      visibleName: user.visibleName || '',
      avatar: user.avatar || '',
      isVerifiedHost,
      role: roles,
    };

    res.status(200).json({
      code: 'S-0000',
      message: 'Sign in successful',
      data: {
        accessToken,
        refreshToken,
        tokenType,
        expiresIn,
        user: userPayload,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/auth/refresh-token
 */
export async function refreshToken(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = req.body?.refreshToken || extractRefreshCookie(req);

    if (!token || typeof token !== 'string') {
      clearRefreshCookie(res);
      throw new AppError('Refresh token is required.', 401, 'A-3005');
    }

    let decoded: { userId?: number; email?: string; type?: string; jti?: string; iat?: number };
    try {
      decoded = jwt.verify(token, config.jwt.refreshSecret) as {
        userId?: number;
        email?: string;
        type?: string;
        jti?: string;
        iat?: number;
      };
    } catch (_err) {
      clearRefreshCookie(res);
      throw new AppError('Invalid or expired refresh token.', 401, 'A-3005');
    }

    if (!decoded || typeof decoded.userId !== 'number' || decoded.type !== 'refresh') {
      clearRefreshCookie(res);
      throw new AppError('Invalid refresh token payload.', 401, 'A-3005');
    }

    if (decoded.jti) {
      const stored = await cacheService.get<{ userId: number }>(`auth:rt:${decoded.jti}`);
      if (!stored || stored.userId !== decoded.userId) {
        clearRefreshCookie(res);
        throw new AppError('Refresh token has been revoked or already used.', 401, 'A-3005');
      }
    }

    const revokedBefore = await cacheService.get<number>(
      `auth:rt_revoked_before:${decoded.userId}`
    );
    if (revokedBefore && decoded.iat && decoded.iat * 1000 < revokedBefore) {
      clearRefreshCookie(res);
      throw new AppError('Refresh token has been revoked.', 401, 'A-3005');
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!user || user.deletedAt !== null) {
      throw new AppError('User account not found.', 401, 'A-3005');
    }

    if (user.bannedAt !== null) {
      throw new AppError('User account has been banned.', 403, 'A-3002');
    }

    if (decoded.jti) {
      await cacheService.del(`auth:rt:${decoded.jti}`);
    }

    const issued = await issueTokens(user);

    setRefreshCookie(res, issued.refreshToken);

    res.status(200).json({
      code: 'S-0000',
      message: 'Token refreshed successfully',
      data: {
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        tokenType: issued.tokenType,
        expiresIn: issued.expiresIn,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/auth/forgot-password
 */
export async function forgotPassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email } = req.body || {};
    const normalizedEmail =
      typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      const errors: FieldValidationError[] = [
        { field: 'email', tag: 'email', value: String(email ?? '') },
      ];
      throw new AppError('Validation failed.', 400, 'T-2007', errors, errors);
    }

    const user = await prisma.user.findFirst({
      where: {
        email: {
          equals: normalizedEmail,
          mode: 'insensitive',
        },
        deletedAt: null,
      },
    });

    if (!user) {
      throw new AppError('This email is not registered.', 404, 'DB-1002');
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedResetToken = hashSecretToken(resetToken);
    const resetPasswordExpiredAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetPasswordToken: hashedResetToken,
        resetPasswordExpiredAt,
      },
    });

    const payload = Buffer.from(
      JSON.stringify({
        email: user.email,
        resetPasswordToken: resetToken,
      })
    ).toString('base64');

    const resetUrl = `${config.frontendUrl.replace(/\/+$/, '')}/authen/reset-password?payload=${encodeURIComponent(payload)}`;
    void emailService.sendPasswordResetEmail(user.email, resetUrl).catch((err) => {
      console.error('[Auth] Failed to send password reset email:', err);
    });

    const isProd = isProductionEnv();

    res.status(200).json({
      code: 'S-0000',
      message: 'Password reset link sent',
      data: {
        ...(!isProd ? { resetPasswordToken: resetToken, payload } : {}),
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/auth/reset-password
 */
export async function resetPassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, password, confirmPassword, resetPasswordToken } =
      req.body || {};

    const normalizedEmail =
      typeof email === 'string' ? email.trim().toLowerCase() : '';

    const validationErrors: FieldValidationError[] = [];

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      validationErrors.push({
        field: 'email',
        tag: 'email',
        value: String(email ?? ''),
      });
    }

    if (!password || typeof password !== 'string' || password.length < 8) {
      validationErrors.push({
        field: 'password',
        tag: 'min',
        value: '',
      });
    }

    if (
      confirmPassword !== undefined &&
      typeof password === 'string' &&
      password !== confirmPassword
    ) {
      validationErrors.push({
        field: 'confirmPassword',
        tag: 'match',
        value: '',
      });
    }

    if (validationErrors.length > 0) {
      throw new AppError(
        'Validation failed.',
        400,
        'T-2007',
        validationErrors,
        validationErrors
      );
    }

    if (!resetPasswordToken || typeof resetPasswordToken !== 'string') {
      throw new AppError(
        'Reset password token already used.',
        400,
        'A-3010'
      );
    }

    const user = await prisma.user.findFirst({
      where: {
        email: {
          equals: normalizedEmail,
          mode: 'insensitive',
        },
        deletedAt: null,
      },
    });

    const incomingHash = hashSecretToken(resetPasswordToken);
    if (
      !user ||
      !user.resetPasswordToken ||
      !timingSafeEqualStr(user.resetPasswordToken, incomingHash) ||
      (user.resetPasswordExpiredAt && user.resetPasswordExpiredAt < new Date())
    ) {
      throw new AppError(
        'Reset password token already used.',
        400,
        'A-3010'
      );
    }

    const isSameAsCurrent = await bcrypt.compare(password, user.password);
    if (isSameAsCurrent) {
      throw new AppError(
        'New password cannot be the same as your current password.',
        400,
        'A-3012'
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetPasswordToken: null,
        resetPasswordExpiredAt: null,
      },
    });

    await cacheService.set(
      `auth:rt_revoked_before:${user.id}`,
      Date.now(),
      parseDurationToSeconds(config.jwt.refreshExpiresIn)
    );

    res.status(200).json({
      code: 'S-0000',
      message: 'Password has been reset successfully.',
      data: null,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/auth/profile
 */
export async function getProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'A-3005');
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!user || user.deletedAt !== null) {
      throw new AppError('User not found.', 404, 'DB-1002');
    }

    // Cycle-aware unban quota, suspension reason, and last appeal note
    const [appealStats, isVerifiedHost] = await Promise.all([
      getAccountAppealCycleStats(user.id),
      resolveVerifiedHostFlag(user.id, user.isVerifiedHost),
    ]);

    const roles = formatUserRoles(user.userRoles, user.isBecomeToHost);

    const profileData = {
      id: user.id,
      email: user.email,
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      visibleName: user.visibleName || '',
      avatar: user.avatar || '',
      phone: user.phone || '',
      isVerified: user.isVerified,
      isBecomeToHost: user.isBecomeToHost,
      isVerifiedHost,
      isBannedReview: user.isBannedReview,
      isBannedAllProperties: user.isBannedAllProperties,
      unbanAllPropertiesRequestCount: appealStats.unbanAllPropertiesRequestCount,
      hasPendingUnbanAllPropertiesRequest: appealStats.hasPendingUnbanAllPropertiesRequest,
      suspensionReason: appealStats.suspensionReason,
      lastAppealNote: appealStats.lastAppealNote,
      role: roles,
    };

    res.status(200).json({
      code: 'S-0000',
      message: 'Success',
      data: profileData,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/users/:userId/change-password
 */
export async function changePassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'A-3005');
    }

    let targetUserId: number;
    if (req.params.userId === 'me' || !req.params.userId) {
      targetUserId = req.user.id;
    } else {
      targetUserId = parseInt(req.params.userId, 10);
      if (isNaN(targetUserId)) {
        throw new AppError('Invalid user ID.', 400, 'T-2007');
      }
    }

    const isAdmin = req.user.roles.some(
      (r) => r.name.toLowerCase() === 'admin'
    );
    if (req.user.id !== targetUserId && !isAdmin) {
      throw new AppError(
        'Access forbidden. Cannot change another user password.',
        403,
        'A-3007'
      );
    }

    const { oldPassword, newPassword, confirmPassword } = req.body || {};

    const validationErrors: FieldValidationError[] = [];

    if (!oldPassword || typeof oldPassword !== 'string') {
      validationErrors.push({
        field: 'oldPassword',
        tag: 'required',
        value: '',
      });
    }

    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
      validationErrors.push({
        field: 'newPassword',
        tag: 'min',
        value: '',
      });
    }

    if (
      confirmPassword !== undefined &&
      typeof newPassword === 'string' &&
      newPassword !== confirmPassword
    ) {
      validationErrors.push({
        field: 'confirmPassword',
        tag: 'match',
        value: '',
      });
    }

    if (validationErrors.length > 0) {
      throw new AppError(
        'Validation failed.',
        400,
        'T-2007',
        validationErrors,
        validationErrors
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!user || user.deletedAt !== null) {
      throw new AppError('User not found.', 404, 'DB-1002');
    }

    const isOldPasswordCorrect = await bcrypt.compare(
      oldPassword,
      user.password
    );
    if (!isOldPasswordCorrect) {
      throw new AppError('Wrong password.', 400, 'A-3011');
    }

    const isSameAsOld =
      newPassword === oldPassword ||
      (await bcrypt.compare(newPassword, user.password));
    if (isSameAsOld) {
      throw new AppError('New password same as old password.', 400, 'A-3012');
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedNewPassword,
      },
    });

    // Invalidate all active refresh tokens for this user
    await cacheService.set(
      `auth:rt_revoked_before:${user.id}`,
      Date.now(),
      parseDurationToSeconds(config.jwt.refreshExpiresIn)
    );

    res.status(200).json({
      code: 'S-0000',
      message: 'Password changed successfully.',
      data: null,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Helper to extract an uploaded image file from req.file or req.files
 */
function extractUploadedAvatarFile(req: Request): Express.Multer.File | undefined {
  if (req.file) {
    return req.file;
  }
  if (Array.isArray(req.files) && req.files.length > 0) {
    const preferred = req.files.find((f) =>
      ['avatar', 'image', 'profileImage', 'file'].includes(f.fieldname)
    );
    return preferred || req.files[0];
  }
  if (req.files && typeof req.files === 'object') {
    const filesMap = req.files as Record<string, Express.Multer.File[]>;
    for (const key of ['avatar', 'image', 'profileImage', 'file']) {
      if (Array.isArray(filesMap[key]) && filesMap[key].length > 0) {
        return filesMap[key][0];
      }
    }
    const firstKey = Object.keys(filesMap)[0];
    if (firstKey && Array.isArray(filesMap[firstKey]) && filesMap[firstKey].length > 0) {
      return filesMap[firstKey][0];
    }
  }
  return undefined;
}

/**
 * PUT /api/v1/users/:userId
 */
export async function updateUserProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'A-3005');
    }

    let targetUserId: number;
    if (req.params.userId === 'me' || !req.params.userId) {
      targetUserId = req.user.id;
    } else {
      targetUserId = parseInt(req.params.userId, 10);
      if (isNaN(targetUserId)) {
        throw new AppError('Invalid user ID.', 400, 'T-2007');
      }
    }

    const isAdmin = req.user.roles.some(
      (r) => r.name.toLowerCase() === 'admin'
    );
    if (req.user.id !== targetUserId && !isAdmin) {
      throw new AppError(
        'Access forbidden. Cannot update another user profile.',
        403,
        'A-3007'
      );
    }

    const existingUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!existingUser || existingUser.deletedAt !== null) {
      throw new AppError('User not found.', 404, 'DB-1002');
    }

    const body = req.body || {};
    const rawFirstName =
      body.firstName !== undefined ? body.firstName : body.firstname;
    const rawLastName =
      body.lastName !== undefined ? body.lastName : body.lastname;
    const rawVisibleName =
      body.visibleName !== undefined ? body.visibleName : body.visible_name;
    const rawPhone = body.phone;

    const validationErrors: FieldValidationError[] = [];

    let updatedFirstName = existingUser.firstName;
    if (rawFirstName !== undefined) {
      const trimmed = String(rawFirstName).trim();
      if (!trimmed) {
        validationErrors.push({
          field: 'firstName',
          tag: 'required',
          value: String(rawFirstName),
        });
      } else {
        updatedFirstName = trimmed;
      }
    }

    let updatedLastName = existingUser.lastName;
    if (rawLastName !== undefined) {
      const trimmed = String(rawLastName).trim();
      if (!trimmed) {
        validationErrors.push({
          field: 'lastName',
          tag: 'required',
          value: String(rawLastName),
        });
      } else {
        updatedLastName = trimmed;
      }
    }

    let updatedVisibleName = existingUser.visibleName;
    if (rawVisibleName !== undefined) {
      const trimmed =
        rawVisibleName === null ? '' : String(rawVisibleName).trim();
      if (trimmed.length > 100) {
        validationErrors.push({
          field: 'visibleName',
          tag: 'max',
          value: trimmed,
        });
      } else {
        updatedVisibleName = trimmed.length > 0 ? trimmed : null;
      }
    }

    let updatedPhone = existingUser.phone;
    if (rawPhone !== undefined && rawPhone !== null) {
      const normalizedPhone = String(rawPhone).trim().replace(/[-\s]/g, '');
      if (!normalizedPhone || !PHONE_REGEX.test(normalizedPhone)) {
        validationErrors.push({
          field: 'phone',
          tag: 'phone',
          value: String(rawPhone),
        });
      } else {
        updatedPhone = normalizedPhone;
      }
    }

    if (validationErrors.length > 0) {
      throw new AppError(
        'Validation failed.',
        400,
        'T-2007',
        validationErrors,
        validationErrors
      );
    }

    // Check duplicate phone if phone is being changed/provided
    if (
      updatedPhone &&
      updatedPhone !== existingUser.phone
    ) {
      const duplicatePhoneUser = await prisma.user.findFirst({
        where: {
          phone: updatedPhone,
          id: { not: targetUserId },
        },
      });
      if (duplicatePhoneUser) {
        throw new AppError('Phone number already exists.', 409, 'A-3004');
      }
    } else if (rawPhone !== undefined && updatedPhone) {
      // Even if same phone, double check no other user holds it
      const duplicatePhoneUser = await prisma.user.findFirst({
        where: {
          phone: updatedPhone,
          id: { not: targetUserId },
        },
      });
      if (duplicatePhoneUser) {
        throw new AppError('Phone number already exists.', 409, 'A-3004');
      }
    }

    // Handle optional avatar image upload via Sharp WebP + S3/MinIO adapter
    let updatedAvatar = existingUser.avatar;
    const oldAvatarToDelete = existingUser.avatar;
    let newlyUploadedAvatarUrl: string | null = null;
    const uploadedFile = extractUploadedAvatarFile(req);
    if (uploadedFile && uploadedFile.buffer) {
      newlyUploadedAvatarUrl = await uploadImageAsWebp(
        uploadedFile.buffer,
        'avatars',
        uploadedFile.originalname
      );
      updatedAvatar = newlyUploadedAvatarUrl;
    } else if (typeof body.avatar === 'string' && body.avatar.trim().length > 0) {
      const candidate = body.avatar.trim();
      if (!isAllowedClientImageUrl(candidate)) {
        throw new AppError('Invalid avatar URL.', 400, 'T-2007');
      }
      updatedAvatar = candidate;
    }

    let updatedUser;
    try {
      updatedUser = await prisma.user.update({
        where: { id: targetUserId },
        data: {
          firstName: updatedFirstName,
          lastName: updatedLastName,
          visibleName: updatedVisibleName,
          phone: updatedPhone,
          avatar: updatedAvatar,
          updatedAt: new Date(),
        },
        include: {
          userRoles: {
            include: {
              role: true,
            },
          },
        },
      });
    } catch (dbErr) {
      if (newlyUploadedAvatarUrl) {
        await deleteObjectFromS3(newlyUploadedAvatarUrl, 'avatars');
      }
      throw dbErr;
    }

    if (newlyUploadedAvatarUrl && oldAvatarToDelete && oldAvatarToDelete !== newlyUploadedAvatarUrl) {
      await deleteObjectFromS3(oldAvatarToDelete, 'avatars');
    }

    // Cycle-aware unban quota, suspension reason, and last appeal note
    const appealStats = await getAccountAppealCycleStats(updatedUser.id);

    const roles = formatUserRoles(
      updatedUser.userRoles,
      updatedUser.isBecomeToHost
    );

    const updatedUserProfile = {
      id: updatedUser.id,
      email: updatedUser.email,
      firstName: updatedUser.firstName || '',
      lastName: updatedUser.lastName || '',
      visibleName: updatedUser.visibleName || '',
      avatar: updatedUser.avatar || '',
      phone: updatedUser.phone || '',
      isVerified: updatedUser.isVerified,
      isBecomeToHost: updatedUser.isBecomeToHost,
      isVerifiedHost: updatedUser.isVerifiedHost,
      isBannedReview: updatedUser.isBannedReview,
      isBannedAllProperties: updatedUser.isBannedAllProperties,
      unbanAllPropertiesRequestCount: appealStats.unbanAllPropertiesRequestCount,
      hasPendingUnbanAllPropertiesRequest: appealStats.hasPendingUnbanAllPropertiesRequest,
      suspensionReason: appealStats.suspensionReason,
      lastAppealNote: appealStats.lastAppealNote,
      role: roles,
    };

    res.status(200).json({
      code: 'S-0000',
      message: 'Profile updated successfully',
      data: updatedUserProfile,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/auth/sign-out
 */
export async function signOut(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'A-3005');
    }

    const token = req.body?.refreshToken || extractRefreshCookie(req);
    if (token && typeof token === 'string') {
      try {
        const decoded = jwt.verify(token, config.jwt.refreshSecret) as {
          jti?: string;
          userId?: number;
        };
        if (decoded?.jti && decoded.userId === req.user.id) {
          await cacheService.del(`auth:rt:${decoded.jti}`);
        }
      } catch {
        // Ignore invalid/expired token on sign-out
      }
    }

    // Invalidate all active refresh tokens for current user
    await cacheService.set(
      `auth:rt_revoked_before:${req.user.id}`,
      Date.now(),
      parseDurationToSeconds(config.jwt.refreshExpiresIn)
    );

    clearRefreshCookie(res);

    res.status(200).json({
      code: 'S-0000',
      message: 'Signed out successfully',
      data: null,
    });
  } catch (error) {
    next(error);
  }
}
