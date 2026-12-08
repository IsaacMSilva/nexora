import { createHash, randomBytes } from 'node:crypto';
import type { DB } from '../db.ts';

export const SESSION_COOKIE = 'nexora_session';

export interface SessionUser {
  id: number;
  email: string;
  name: string;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Cria uma sessão e devolve o token opaco (vai só para o cookie; no banco fica o hash). */
export function createSession(db: DB, userId: number, days: number): { token: string; expires: Date } {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + days * 86_400_000);
  db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires.toISOString());
  return { token, expires };
}

export function findSessionUser(db: DB, token: string): SessionUser | undefined {
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
    )
    .get(sha256(token), new Date().toISOString()) as SessionUser | undefined;
  return row ? { id: Number(row.id), email: row.email, name: row.name } : undefined;
}

export function deleteSession(db: DB, token: string) {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
}

export function purgeExpiredSessions(db: DB) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}
