import { Router, type CookieOptions } from 'express';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { HttpError } from '../errors.ts';
import { getDummyHash, hashPassword, needsRehash, verifyPassword } from '../auth/password.ts';
import { createSession, deleteSession, deleteUserSessions, purgeExpired, sessionCookieName } from '../auth/sessions.ts';
import { requireAuth, currentUser } from '../middleware/auth.ts';
import { limiter } from '../middleware/rateLimit.ts';

const email = z.string().trim().toLowerCase().email('E-mail inválido.').max(254);
const registerSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome.').max(80),
  email,
  password: z.string().min(10, 'A senha precisa de pelo menos 10 caracteres.').max(200),
  // Campo invisível no formulário: pessoas não preenchem, robôs de spam costumam preencher.
  website: z.string().max(200).optional(),
});
const loginSchema = z.object({ email, password: z.string().min(1).max(200) });

const MIN = 60_000;

export function authRoutes(db: DB, config: Config) {
  const router = Router();
  const test = config.NODE_ENV === 'test';
  const cookieName = sessionCookieName(config.cookieSecure);

  // Força bruta e cadastro em massa: limites por IP, guardados no banco.
  const loginByIp = limiter(db, { name: 'login-ip', windowMs: 15 * MIN, limit: test ? 1000 : 20, message: 'Muitas tentativas. Aguarde alguns minutos.' });
  const registerByIp = limiter(db, { name: 'register-ip', windowMs: 60 * MIN, limit: test ? 1000 : 10, message: 'Muitos cadastros a partir desta rede. Tente mais tarde.' });
  // Credential stuffing (muitos IPs tentando a mesma conta): só tentativas que falharam contam.
  const loginByAccount = limiter(db, {
    name: 'login-account',
    windowMs: 15 * MIN,
    limit: test ? 5 : 10,
    onlyFailures: true,
    key: (req) => (typeof req.body?.email === 'string' ? `conta:${req.body.email.trim().toLowerCase()}` : undefined),
    message: 'Muitas tentativas para esta conta. Aguarde 15 minutos.',
  });

  const cookie = (expires: Date): CookieOptions => ({
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
    expires,
  });

  router.post('/register', registerByIp, async (req, res) => {
    const body = registerSchema.parse(req.body);
    if (body.website) throw new HttpError(400, 'rejected', 'Não foi possível criar a conta.');
    const hash = await hashPassword(body.password);
    // O índice único em lower(email) resolve a corrida entre dois cadastros simultâneos.
    const created = await db.one<{ id: number }>(
      'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id',
      [body.email, body.name, hash],
    );
    if (!created) throw new HttpError(409, 'email_taken', 'Já existe uma conta com este e-mail.');
    const id = Number(created.id);
    const s = await createSession(db, id, config.SESSION_DAYS);
    res.cookie(cookieName, s.token, cookie(s.expires));
    req.log?.info({ userId: id }, 'conta criada');
    res.status(201).json({ user: { id, email: body.email, name: body.name } });
  });

  router.post('/login', loginByIp, loginByAccount, async (req, res) => {
    const body = loginSchema.parse(req.body);
    const user = await db.one<{ id: number; email: string; name: string; password_hash: string }>(
      'SELECT id, email, name, password_hash FROM users WHERE lower(email) = $1',
      [body.email],
    );
    // Verifica mesmo sem usuário, para não revelar pelo tempo de resposta quais e-mails existem.
    const ok = await verifyPassword(body.password, user?.password_hash ?? (await getDummyHash()));
    if (!user || !ok) {
      req.log?.warn('login recusado');
      throw new HttpError(401, 'invalid_credentials', 'E-mail ou senha incorretos.');
    }
    const id = Number(user.id);
    // Contas criadas com custo de hash menor são atualizadas no primeiro login.
    if (needsRehash(user.password_hash)) {
      await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(body.password), id]);
    }
    await purgeExpired(db);
    const s = await createSession(db, id, config.SESSION_DAYS);
    res.cookie(cookieName, s.token, cookie(s.expires));
    res.json({ user: { id, email: user.email, name: user.name } });
  });

  router.post('/logout', async (req, res) => {
    const token = req.cookies?.[cookieName];
    if (typeof token === 'string' && token.length < 200) await deleteSession(db, token);
    res.clearCookie(cookieName, { path: '/', secure: config.cookieSecure, httpOnly: true, sameSite: 'lax' });
    res.status(204).end();
  });

  // Encerra a sessão em todos os aparelhos (útil se a pessoa suspeitar que alguém entrou na conta).
  router.post('/logout-all', requireAuth, async (req, res) => {
    await deleteUserSessions(db, currentUser(req).id);
    req.log?.info({ userId: currentUser(req).id }, 'todas as sessões encerradas');
    res.clearCookie(cookieName, { path: '/', secure: config.cookieSecure, httpOnly: true, sameSite: 'lax' });
    res.status(204).end();
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: currentUser(req) });
  });

  return router;
}
