import type { RequestHandler } from 'express';
import type { DB } from '../db.ts';
import { HttpError } from '../errors.ts';
import { findSessionUser, SESSION_COOKIE, type SessionUser } from '../auth/sessions.ts';

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

/** Carrega o usuário da sessão (se houver) em req.user. */
export const loadUser = (db: DB): RequestHandler => (req, _res, next) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (typeof token === 'string' && token.length > 0 && token.length < 200) req.user = findSessionUser(db, token);
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(new HttpError(401, 'unauthenticated', 'Faça login para continuar.'));
  next();
};

/** Usuário autenticado (use só depois de requireAuth). */
export const currentUser = (req: Express.Request): SessionUser => {
  if (!req.user) throw new HttpError(401, 'unauthenticated', 'Faça login para continuar.');
  return req.user;
};
