import type { RequestHandler } from 'express';
import { HttpError } from '../errors.ts';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Proteção contra CSRF, somada ao cookie SameSite=Lax: navegadores sempre enviam
 * o cabeçalho Origin em POST/PUT/PATCH/DELETE vindos de outro site. Se ele existir
 * e não estiver na lista de origens permitidas, a requisição é recusada.
 */
export const checkOrigin = (allowed: string[]): RequestHandler => (req, _res, next) => {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin && !allowed.includes(origin)) return next(new HttpError(403, 'forbidden_origin', 'Origem não permitida.'));
  next();
};
