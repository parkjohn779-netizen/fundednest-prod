import { UserRole } from '../../models/User';

export interface AuthPayload {
  sub: string;
  role: UserRole;
  email: string;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthPayload;
      requestId?: string;
      deviceFingerprint?: string;
      clientIp?: string;
    }
  }
}
