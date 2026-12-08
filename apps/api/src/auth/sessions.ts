import { createHash, randomBytes } from 'node:crypto';
import type { DB } from '../db.ts';

/**
 * Em HTTPS o cookie usa o prefixo __Host-: o navegador só aceita se vier com Secure,
 * Path=/ e sem Domain, o que impede subdomínios de sobrescrever a sessão.
 */
export const sessionCookieName = (secure: boolean) => (secure ? '__Host-nexora_session' : 'nexora_session');

export interface SessionUser {
  id: number;
  email: string;
  name: string;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Cria uma sessão e devolve o token opaco (vai só para o cookie; no banco fica o hash). */
export async function createSession(db: DB, userId: number, days: number): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + days * 86_400_000);
  await db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)', [sha256(token), userId, expires]);
  return { token, expires };
}

export async function findSessionUser(db: DB, token: string): Promise<SessionUser | undefined> {
  const row = await db.one<SessionUser>(
    `SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  return row ? { id: Number(row.id), email: row.email, name: row.name } : undefined;
}

export async function deleteSession(db: DB, token: string) {
  await db.query('DELETE FROM sessions WHERE id = $1', [sha256(token)]);
}

/** Encerra todas as sessões do usuário (ex.: "sair de todos os dispositivos"). */
export async function deleteUserSessions(db: DB, userId: number) {
  await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

/** Limpa sessões vencidas e contadores de rate limit expirados. */
export async function purgeExpired(db: DB) {
  await db.query('DELETE FROM sessions WHERE expires_at <= now()');
  await db.query('DELETE FROM rate_limits WHERE reset_at <= now()');
}
