import { Router, type CookieOptions } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { HttpError } from '../errors.ts';
import { getDummyHash, hashPassword, verifyPassword } from '../auth/password.ts';
import { createSession, deleteSession, SESSION_COOKIE } from '../auth/sessions.ts';
import { requireAuth, currentUser } from '../middleware/auth.ts';

const email = z.string().trim().toLowerCase().email('E-mail inválido.').max(254);
const registerSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome.').max(80),
  email,
  password: z.string().min(10, 'A senha precisa de pelo menos 10 caracteres.').max(200),
});
const loginSchema = z.object({ email, password: z.string().min(1).max(200) });

export function authRoutes(db: DB, config: Config) {
  const router = Router();

  // Limite contra força bruta: 20 tentativas por IP a cada 15 minutos.
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: config.NODE_ENV === 'test' ? 1000 : 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'rate_limited', 'Muitas tentativas. Aguarde alguns minutos.')),
  });

  const cookie = (expires: Date): CookieOptions => ({
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
    expires,
  });

  router.post('/register', limiter, async (req, res) => {
    const body = registerSchema.parse(req.body);
    const exists = db.prepare('SELECT 1 FROM users WHERE email = ?').get(body.email);
    if (exists) throw new HttpError(409, 'email_taken', 'Já existe uma conta com este e-mail.');
    const hash = await hashPassword(body.password);
    const { lastInsertRowid } = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)').run(body.email, body.name, hash);
    const id = Number(lastInsertRowid);
    const s = createSession(db, id, config.SESSION_DAYS);
    res.cookie(SESSION_COOKIE, s.token, cookie(s.expires));
    req.log?.info({ userId: id }, 'conta criada');
    res.status(201).json({ user: { id, email: body.email, name: body.name } });
  });

  router.post('/login', limiter, async (req, res) => {
    const body = loginSchema.parse(req.body);
    const user = db.prepare('SELECT id, email, name, password_hash FROM users WHERE email = ?').get(body.email) as
      | { id: number; email: string; name: string; password_hash: string }
      | undefined;
    // Verifica mesmo sem usuário, para não revelar pelo tempo de resposta quais e-mails existem.
    const ok = await verifyPassword(body.password, user?.password_hash ?? (await getDummyHash()));
    if (!user || !ok) throw new HttpError(401, 'invalid_credentials', 'E-mail ou senha incorretos.');
    const s = createSession(db, Number(user.id), config.SESSION_DAYS);
    res.cookie(SESSION_COOKIE, s.token, cookie(s.expires));
    res.json({ user: { id: Number(user.id), email: user.email, name: user.name } });
  });

  router.post('/logout', (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string') deleteSession(db, token);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.status(204).end();
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: currentUser(req) });
  });

  return router;
}
