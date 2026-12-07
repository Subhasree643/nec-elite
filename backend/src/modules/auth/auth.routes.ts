import { Router } from 'express';
import {
  changePasswordSchema,
  forgotPasswordRequestSchema,
  loginSchema,
  resetPasswordWithCodeSchema,
  updateProfileSchema,
  verifyResetCodeSchema,
} from '@nec-elite/validation';
import { env } from '../../config/env';
import { authenticate, validateBody } from '../../middleware/auth';
import { asyncHandler } from '../../utils/errors';
import {
  changeUserPassword,
  getAuthenticatedUserProfile,
  loginUser,
  requestPasswordReset,
  resetPasswordWithCode,
  revokeRefreshToken,
  rotateRefreshToken,
  updateUserProfile,
  verifyPasswordResetCode,
} from './auth.service';

const REFRESH_COOKIE_NAME = 'nec_refresh_token';

export const authRouter = Router();

authRouter.post(
  '/login',
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as { email: string; password: string };
    const result = await loginUser(email, password, req.ip ?? null);

    if (result.tokens.refreshToken) {
      res.cookie(REFRESH_COOKIE_NAME, result.tokens.refreshToken, {
        httpOnly: true,
        secure: env.COOKIE_SECURE,
        sameSite: 'lax',
        maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 86400 * 1000,
        path: '/api/v1/auth',
      });
    }

    res.json({ success: true, data: result });
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    const bodyToken = (req.body as { refreshToken?: string })?.refreshToken;
    const tokens = await rotateRefreshToken(bodyToken || cookieToken || '');

    if (tokens.refreshToken) {
      res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
        httpOnly: true,
        secure: env.COOKIE_SECURE,
        sameSite: 'lax',
        maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 86400 * 1000,
        path: '/api/v1/auth',
      });
    }

    res.json({ success: true, data: tokens });
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    const bodyToken = (req.body as { refreshToken?: string })?.refreshToken;
    await revokeRefreshToken(bodyToken || cookieToken);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
    res.json({ success: true, data: { loggedOut: true } });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const profile = await getAuthenticatedUserProfile(req.user!.id);
    res.json({
      success: true,
      data: profile,
    });
  }),
);

authRouter.patch(
  '/profile',
  authenticate,
  validateBody(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const data = await updateUserProfile(req.user!, req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

authRouter.delete(
  '/profile/avatar',
  authenticate,
  asyncHandler(async (req, res) => {
    const data = await updateUserProfile(req.user!, { avatarData: null }, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

authRouter.post(
  '/change-password',
  authenticate,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body as {
      currentPassword: string;
      newPassword: string;
    };
    const data = await changeUserPassword(req.user!, currentPassword, newPassword, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

authRouter.post(
  '/forgot-password',
  validateBody(forgotPasswordRequestSchema),
  asyncHandler(async (req, res) => {
    const { email } = req.body as { email: string };
    const data = await requestPasswordReset(email, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

authRouter.post(
  '/verify-reset-code',
  validateBody(verifyResetCodeSchema),
  asyncHandler(async (req, res) => {
    const { email, code } = req.body as { email: string; code: string };
    const data = await verifyPasswordResetCode(email, code);
    res.json({ success: true, data });
  }),
);

authRouter.post(
  '/reset-password',
  validateBody(resetPasswordWithCodeSchema),
  asyncHandler(async (req, res) => {
    const { email, code, newPassword } = req.body as {
      email: string;
      code: string;
      newPassword: string;
    };
    const data = await resetPasswordWithCode(email, code, newPassword, req.ip ?? null);
    res.json({ success: true, data });
  }),
);
