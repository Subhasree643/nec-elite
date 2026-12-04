import { Router } from 'express';
import { loginSchema } from '@nec-elite/validation';
import { env } from '../../config/env';
import { authenticate, validateBody } from '../../middleware/auth';
import { asyncHandler } from '../../utils/errors';
import { loginUser, revokeRefreshToken, rotateRefreshToken } from './auth.service';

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
    res.json({
      success: true,
      data: {
        ...req.user,
        status: 'ACTIVE',
      },
    });
  }),
);
