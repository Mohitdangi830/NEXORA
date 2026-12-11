import type { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: missing Bearer token.' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: empty Bearer token.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      return res.status(401).json({ error: 'Sign in with a verified NEXORA account to use AI features.' });
    }
    req.user = {
      uid: decoded.uid,
      email: decoded.email || `${decoded.uid}@nexora.local`,
      name: decoded.name || (decoded.email ? decoded.email.split('@')[0] : 'NEXORA Member'),
      emailVerified: Boolean(decoded.email_verified),
    };
    return next();
  } catch (err) {
    console.error('Firebase Admin token verification failed:', err instanceof Error ? err.message : err);
    return res.status(401).json({ error: 'Unauthorized: invalid or expired session token.' });
  }
}
