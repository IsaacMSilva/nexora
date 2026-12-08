import type { RequestHandler } from 'express';
import { HttpError } from '../errors.ts';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Proteção contra CSRF, somada ao cookie SameSite=Lax: navegadores sempre enviam
 * o cabeçalho Origin em POST/PUT/PATCH/DELETE vindos de outro site. A requisição só
 * passa se a origem for o próprio site (mesmo protocolo e host) ou estiver na lista
 * APP_ORIGINS (ex.: o Vite em http://localhost:5173 durante o desenvolvimento).
 */
export const checkOrigin = (allowed: string[]): RequestHandler => (req, _res, next) => {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next(); // clientes que não são navegador (curl, testes) não mandam Origin e não carregam cookies de terceiros
  const self = `${req.protocol}://${req.get('host')}`;
  if (origin === self || allowed.includes(origin)) return next();
  next(new HttpError(403, 'forbidden_origin', 'Origem não permitida.'));
};
