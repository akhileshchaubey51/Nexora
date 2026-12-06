import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.js';
import {
  forgotPasswordHandler,
  listSessionsHandler,
  loginHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
  registerHandler,
  resetPasswordHandler,
  revokeSessionHandler,
  verifyEmailHandler,
} from '../controllers/authController.js';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Try again shortly.' },
  },
});

export const authRouter = Router();

authRouter.post('/register', authLimiter, registerHandler);
authRouter.post('/login', authLimiter, loginHandler);
authRouter.post('/refresh', refreshHandler);
authRouter.post('/logout', requireAuth, logoutHandler);
authRouter.get('/me', requireAuth, meHandler);
authRouter.post('/verify-email', verifyEmailHandler);
authRouter.post('/forgot-password', authLimiter, forgotPasswordHandler);
authRouter.post('/reset-password', authLimiter, resetPasswordHandler);
authRouter.get('/sessions', requireAuth, listSessionsHandler);
authRouter.delete('/sessions/:id', requireAuth, revokeSessionHandler);
