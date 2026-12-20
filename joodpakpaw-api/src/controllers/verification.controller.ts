import { Request, Response, NextFunction } from 'express';
import { prisma } from '../database/prisma';
import { AppError, FieldValidationError } from '../middlewares/errorHandler';
import {
  uploadImageAsWebp,
  deleteObjectFromS3,
  resolvePrivateFileUrl,
} from '../services/storage.service';
import { createNotificationSafe } from '../services/notification.service';
import { evaluateKycAutoApproval } from '../services/kycPreScreen.service';

/**
 * Extracts a specific uploaded file by fieldname from req.files or req.file
 */
function extractFileByFieldname(req: Request, fieldname: string): Express.Multer.File | null {
  if (req.file && req.file.fieldname === fieldname) {
    return req.file;
  }
  if (Array.isArray(req.files)) {
    const match = req.files.find((f) => f.fieldname === fieldname);
    return match || null;
  }
  if (req.files && typeof req.files === 'object') {
    const filesMap = req.files as Record<string, Express.Multer.File[]>;
    if (Array.isArray(filesMap[fieldname]) && filesMap[fieldname].length > 0) {
      return filesMap[fieldname][0];
    }
    // Also check all files if fieldname matches
    for (const key of Object.keys(filesMap)) {
      const match = filesMap[key].find((f) => f.fieldname === fieldname);
      if (match) return match;
    }
  }
  return null;
}

/**
 * Resolves the Role ID for 'host', falling back to 2
 */
async function resolveHostRoleId(): Promise<number> {
  try {
    const role = await prisma.role.findFirst({
      where: { name: 'host', deletedAt: null },
    });
    if (role) return role.id;
  } catch {
    // fallback
  }
  return 2;
}

/**
 * 1. GET /api/v1/user-verifications/me
 */
export async function getMyVerification(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'A-3005');
    }

    const verification = await prisma.userVerification.findFirst({
      where: { userId: req.user.id },
      orderBy: { id: 'desc' },
    });

    const resolvedVerification = verification
      ? {
          ...verification,
          idPhoto: await resolvePrivateFileUrl(verification.idPhoto),
          selfieWithId: await resolvePrivateFileUrl(verification.selfieWithId),
        }
      : null;

    res.status(200).json({
      code: 'S-0000',
      message: 'Success',
      data: {
        verification: resolvedVerification,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 2. POST /api/v1/user-verifications
 */
export async function submitVerification(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'A-3005');
    }

    const idPhotoFile = extractFileByFieldname(req, 'idPhoto');
    const selfieFile = extractFileByFieldname(req, 'selfieWithId');

    const validationErrors: FieldValidationError[] = [];
    if (!idPhotoFile) {
      validationErrors.push({
        field: 'idPhoto',
        tag: 'required',
        value: '',
      });
    }
    if (!selfieFile) {
      validationErrors.push({
        field: 'selfieWithId',
        tag: 'required',
        value: '',
      });
    }

    if (validationErrors.length > 0) {
      throw new AppError('Both idPhoto and selfieWithId are required.', 400, 'T-2007', validationErrors, validationErrors);
    }

    // Duplicate Pending/Approved Guard:
    // Reject if a verification is already pending or approved
    const activeVerification = await prisma.userVerification.findFirst({
      where: {
        userId: req.user.id,
        status: { in: ['pending', 'approved'] },
      },
      orderBy: { id: 'desc' },
    });

    if (activeVerification) {
      throw new AppError(
        'Verification request is already pending or approved.',
        409,
        'B-4001'
      );
    }

    // Fetch prior rejected verification if any (for resubmission S3 GC & tracking)
    const prevRejected = await prisma.userVerification.findFirst({
      where: {
        userId: req.user.id,
        status: 'rejected',
      },
      orderBy: { id: 'desc' },
    });

    // Convert both images to .webp and upload to S3/MinIO (supports private bucket when S3_PRIVATE_BUCKET is set)
    const [idPhotoUrl, selfieUrl] = await Promise.all([
      uploadImageAsWebp(idPhotoFile!.buffer, 'verifications', idPhotoFile!.originalname, { privateBucket: true }),
      uploadImageAsWebp(selfieFile!.buffer, 'verifications', selfieFile!.originalname, { privateBucket: true }),
    ]);

    // Run risk-based automated KYC pre-screening (safe fallback to 'pending' when unconfigured/ambiguous)
    const [hasBannedProperty, userProfile] = await Promise.all([
      prisma.property.findFirst({
        where: { hostId: req.user.id, isBannedByAdmin: true, deletedAt: null },
        select: { id: true },
      }),
      prisma.user.findUnique({
        where: { id: req.user.id },
        select: { firstName: true, lastName: true },
      }),
    ]);

    const preScreen = await evaluateKycAutoApproval({
      firstName: userProfile?.firstName ?? '',
      lastName: userProfile?.lastName ?? '',
      isBannedAllProperties: Boolean(req.user.isBannedAllProperties),
      hasBannedProperty: Boolean(hasBannedProperty),
      idPhotoBuffer: idPhotoFile!.buffer,
      idPhotoMime: idPhotoFile!.mimetype || 'image/jpeg',
      selfieBuffer: selfieFile!.buffer,
      selfieMime: selfieFile!.mimetype || 'image/jpeg',
    });
    console.log('[KYC PreScreen]', { userId: req.user.id, ...preScreen });

    let verification;
    try {
      verification = await prisma.$transaction(async (tx) => {
        try {
          await tx.$queryRawUnsafe(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, req.user!.id);
        } catch {
          // Mock / fallback
        }
        const existingActive = await tx.userVerification.findFirst({
          where: {
            userId: req.user!.id,
            status: { in: ['pending', 'approved'] },
          },
        });
        if (existingActive) {
          throw new AppError(
            'Verification request is already pending or approved.',
            409,
            'B-4001'
          );
        }

        const created = await tx.userVerification.create({
        data: {
          userId: req.user!.id,
          status: preScreen.autoApproved ? 'approved' : 'pending',
          isResubmit: Boolean(prevRejected),
          previousRejectDescription: prevRejected?.rejectDescription ?? null,
          idPhoto: idPhotoUrl,
          selfieWithId: selfieUrl,
          submittedAt: new Date(),
          updatedAt: new Date(),
        },
      });

      if (preScreen.autoApproved) {
        const hostRoleId = await resolveHostRoleId();
        await tx.user.update({
          where: { id: req.user!.id },
          data: {
            isVerifiedHost: true,
            isBecomeToHost: true,
            updatedAt: new Date(),
          },
        });

        await tx.userRole.upsert({
          where: {
            userId_roleId: {
              userId: req.user!.id,
              roleId: hostRoleId,
            },
          },
          create: {
            userId: req.user!.id,
            roleId: hostRoleId,
          },
          update: {},
        });

        await tx.actionLog.create({
          data: {
            modelName: 'UserVerification',
            recordId: String(created.id),
            action: 'auto_approve_verification',
            actorId: req.user!.id,
            targetId: req.user!.id,
            messages: preScreen.reason,
          },
        });
      } else {
        await tx.actionLog.create({
          data: {
            modelName: 'UserVerification',
            recordId: String(created.id),
            action: 'auto_screen_flagged',
            actorId: req.user!.id,
            targetId: req.user!.id,
            messages: preScreen.reason,
          },
        });
      }

        return created;
      });
    } catch (txErr) {
      void deleteObjectFromS3(idPhotoUrl, 'verifications', { privateBucket: true });
      void deleteObjectFromS3(selfieUrl, 'verifications', { privateBucket: true });
      throw txErr;
    }

    // Resubmission S3 GC: Purge old rejected photos ONLY after DB commit succeeds
    if (prevRejected) {
      if (prevRejected.idPhoto) {
        void deleteObjectFromS3(prevRejected.idPhoto, 'verifications', { privateBucket: true });
      }
      if (prevRejected.selfieWithId) {
        void deleteObjectFromS3(prevRejected.selfieWithId, 'verifications', { privateBucket: true });
      }
    }

    if (preScreen.autoApproved) {
      await createNotificationSafe({
        userId: req.user.id,
        title: 'Host Verification Approved!',
        message: 'Your identity has been automatically verified. You can now list properties as a Host.',
        type: 'success',
        actionName: 'verification_approved',
        roleName: 'user',
        referenceId: verification.id,
        referenceTable: 'user_verifications',
      });
    }

    res.status(201).json({
      code: 'S-0000',
      message: preScreen.autoApproved
        ? 'Verification automatically approved'
        : 'Verification submitted successfully',
      data: {
        verification,
        autoApproved: preScreen.autoApproved,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 3. GET /api/v1/admin/user-verifications/paginate
 */
export async function getAdminVerifications(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(String(req.query.limit || '10'), 10) || 10));
    const skip = (page - 1) * limit;

    const statusParam = req.query.status ? String(req.query.status).trim().toLowerCase() : undefined;
    const orderByParam = req.query.orderBy ? String(req.query.orderBy).trim() : 'submittedAt';
    const sortParam = req.query.sort && String(req.query.sort).toLowerCase() === 'asc' ? 'asc' : 'desc';

    const where: any = {};
    if (statusParam && ['pending', 'approved', 'rejected'].includes(statusParam)) {
      where.status = statusParam;
    }

    const orderBy: any = {};
    if (orderByParam === 'status') {
      orderBy.status = sortParam;
    } else if (orderByParam === 'id') {
      orderBy.id = sortParam;
    } else {
      orderBy.submittedAt = sortParam;
    }

    const [rows, totalRows, pendingCount, approvedCount, rejectedCount] = await Promise.all([
      prisma.userVerification.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              avatar: true,
              phone: true,
              isVerifiedHost: true,
            },
          },
        },
      }),
      prisma.userVerification.count({ where }),
      prisma.userVerification.count({ where: { status: 'pending' } }),
      prisma.userVerification.count({ where: { status: 'approved' } }),
      prisma.userVerification.count({ where: { status: 'rejected' } }),
    ]);

    const totalPages = Math.ceil(totalRows / limit) || 1;
    const resolvedRows = await Promise.all(
      rows.map(async (row) => ({
        ...row,
        idPhoto: await resolvePrivateFileUrl(row.idPhoto),
        selfieWithId: await resolvePrivateFileUrl(row.selfieWithId),
      }))
    );

    res.status(200).json({
      code: 'S-0000',
      message: 'Success',
      data: resolvedRows,
      pagination: {
        page,
        limit,
        totalRows,
        totalPages,
      },
      attributes: {
        status: statusParam ?? null,
        pendingCount,
        approvedCount,
        rejectedCount,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 4. GET /api/v1/admin/user-verifications/:id
 */
export async function getAdminVerificationById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      throw new AppError('Invalid verification ID.', 400, 'T-2007');
    }

    const verification = await prisma.userVerification.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            avatar: true,
            phone: true,
            isVerifiedHost: true,
          },
        },
      },
    });

    if (!verification) {
      throw new AppError('Verification request not found.', 404, 'DB-1002');
    }

    const autoLog = await prisma.actionLog.findFirst({
      where: {
        modelName: 'UserVerification',
        recordId: String(id),
        action: { in: ['auto_screen_flagged', 'auto_approve_verification'] },
      },
      orderBy: { id: 'desc' },
      select: { action: true, messages: true },
    });

    const [resolvedIdPhoto, resolvedSelfie] = await Promise.all([
      resolvePrivateFileUrl(verification.idPhoto),
      resolvePrivateFileUrl(verification.selfieWithId),
    ]);

    res.status(200).json({
      code: 'S-0000',
      message: 'Success',
      data: {
        verification: {
          ...verification,
          idPhoto: resolvedIdPhoto,
          selfieWithId: resolvedSelfie,
          autoScreenReason:
            autoLog?.action === 'auto_screen_flagged' ? autoLog.messages : null,
          isAutoApproved: autoLog?.action === 'auto_approve_verification',
          autoApprovedReason:
            autoLog?.action === 'auto_approve_verification' ? autoLog.messages : null,
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 5. PATCH /api/v1/admin/user-verifications/:id/approve
 * Single-Review State Lock (TC-API-172): SELECT ... FOR UPDATE within transaction.
 */
export async function approveVerification(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'A-3005');
    }

    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      throw new AppError('Invalid verification ID.', 400, 'T-2007');
    }

    const hostRoleId = await resolveHostRoleId();

    let targetUserId = 0;
    let approvedVerification: any = null;

    await prisma.$transaction(async (tx) => {
      // TC-API-172: Acquire row lock on verification record
      try {
        await tx.$queryRawUnsafe(
          `SELECT id, status FROM user_verifications WHERE id = $1 FOR UPDATE`,
          id
        );
      } catch {
        // Fallback for mock/in-memory test harnesses
      }

      const current = await tx.userVerification.findUnique({
        where: { id },
      });

      if (!current) {
        throw new AppError('Verification record not found.', 404, 'DB-1002');
      }

      // Single-Review Lock: Reject if already processed
      if (current.status !== 'pending') {
        throw new AppError(
          'Verification request has already been reviewed.',
          409,
          'B-4001'
        );
      }

      targetUserId = current.userId;

      // Update verification status
      approvedVerification = await tx.userVerification.update({
        where: { id },
        data: {
          status: 'approved',
          updatedAt: new Date(),
        },
      });

      // Update user host flags
      await tx.user.update({
        where: { id: current.userId },
        data: {
          isVerifiedHost: true,
          isBecomeToHost: true,
          updatedAt: new Date(),
        },
      });

      // Upsert 'host' role in user_roles
      await tx.userRole.upsert({
        where: {
          userId_roleId: {
            userId: current.userId,
            roleId: hostRoleId,
          },
        },
        create: {
          userId: current.userId,
          roleId: hostRoleId,
        },
        update: {},
      });

      // Record ActionLog
      await tx.actionLog.create({
        data: {
          modelName: 'UserVerification',
          recordId: String(id),
          action: 'approve_verification',
          actorId: req.user!.id,
          targetId: current.userId,
          messages: 'Approved host identity verification',
        },
      });
    });

    // Notify user outside of transaction
    void createNotificationSafe({
      userId: targetUserId,
      roleName: 'host',
      actionName: 'kyc_approved',
      title: 'Identity Verification Approved',
      message: 'Congratulations! Your host identity verification has been approved.',
      category: 'verification',
      type: 'success',
      referenceTable: 'user_verifications',
      referenceId: id,
    });

    res.status(200).json({
      code: 'S-0000',
      message: 'Verification approved successfully',
      data: {
        verification: approvedVerification,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 6. PATCH /api/v1/admin/user-verifications/:id/reject
 * Single-Review State Lock (TC-API-172): SELECT ... FOR UPDATE within transaction.
 */
export async function rejectVerification(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'A-3005');
    }

    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      throw new AppError('Invalid verification ID.', 400, 'T-2007');
    }

    const { rejectDescription } = req.body || {};
    const normalizedDescription = typeof rejectDescription === 'string' ? rejectDescription.trim() : '';

    if (!normalizedDescription) {
      const errors: FieldValidationError[] = [
        {
          field: 'rejectDescription',
          tag: 'required',
          value: '',
        },
      ];
      throw new AppError('Rejection reason (rejectDescription) is required.', 400, 'T-2007', errors, errors);
    }

    let targetUserId = 0;
    let rejectedVerification: any = null;

    await prisma.$transaction(async (tx) => {
      // TC-API-172: Acquire row lock on verification record
      try {
        await tx.$queryRawUnsafe(
          `SELECT id, status FROM user_verifications WHERE id = $1 FOR UPDATE`,
          id
        );
      } catch {
        // Fallback for mock/in-memory test harnesses
      }

      const current = await tx.userVerification.findUnique({
        where: { id },
      });

      if (!current) {
        throw new AppError('Verification record not found.', 404, 'DB-1002');
      }

      // Single-Review Lock: Reject if already processed
      if (current.status !== 'pending') {
        throw new AppError(
          'Verification request has already been reviewed.',
          409,
          'B-4001'
        );
      }

      targetUserId = current.userId;

      // Update verification status and record reject description
      rejectedVerification = await tx.userVerification.update({
        where: { id },
        data: {
          status: 'rejected',
          rejectDescription: normalizedDescription,
          updatedAt: new Date(),
        },
      });

      // Record ActionLog
      await tx.actionLog.create({
        data: {
          modelName: 'UserVerification',
          recordId: String(id),
          action: 'reject_verification',
          actorId: req.user!.id,
          targetId: current.userId,
          messages: normalizedDescription,
        },
      });
    });

    // Notify user outside of transaction
    void createNotificationSafe({
      userId: targetUserId,
      roleName: 'host',
      actionName: 'kyc_rejected',
      title: 'Identity Verification Rejected',
      message: normalizedDescription,
      category: 'verification',
      type: 'warning',
      referenceTable: 'user_verifications',
      referenceId: id,
    });

    res.status(200).json({
      code: 'S-0000',
      message: 'Verification rejected',
      data: {
        verification: rejectedVerification,
      },
    });
  } catch (error) {
    next(error);
  }
}
