import { createHash } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit, type ClientRateLimitInfo, type Options, type Store } from 'express-rate-limit';
import type { DB } from '../db.ts';
import { HttpError } from '../errors.ts';

/**
 * Guarda os contadores no Postgres. Na Vercel cada requisição pode cair numa instância
 * diferente do servidor; com contadores em memória, um atacante passaria do limite
 * simplesmente distribuindo as tentativas. As chaves são SHA-256: o banco não guarda IP nem e-mail.
 */
export class PgStore implements Store {
  localKeys = false;
  prefix: string;
  private windowMs = 60_000;
  private db: DB;

  constructor(db: DB, name: string) {
    this.db = db;
    this.prefix = `${name}:`;
  }

  init(options: Options) {
    this.windowMs = options.windowMs;
  }

  private key(k: string) {
    return createHash('sha256').update(this.prefix + k).digest('hex');
  }

  async increment(k: string): Promise<ClientRateLimitInfo> {
    const row = await this.db.one<{ hits: number; reset_at: Date }>(
      `INSERT INTO rate_limits (key, hits, reset_at) VALUES ($1, 1, now() + make_interval(secs => $2::float8))
       ON CONFLICT (key) DO UPDATE SET
         hits     = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.hits + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
       RETURNING hits, reset_at`,
      [this.key(k), this.windowMs / 1000],
    );
    return { totalHits: Number(row!.hits), resetTime: new Date(row!.reset_at) };
  }

  async decrement(k: string) {
    await this.db.query('UPDATE rate_limits SET hits = GREATEST(hits - 1, 0) WHERE key = $1', [this.key(k)]);
  }

  async resetKey(k: string) {
    await this.db.query('DELETE FROM rate_limits WHERE key = $1', [this.key(k)]);
  }
}

interface LimitOptions {
  name: string;
  windowMs: number;
  limit: number;
  message: string;
  /** Padrão: IP (com IPv6 agrupado por /56). */
  key?: (req: Request) => string | undefined;
  /** Conta só respostas com erro (ex.: logins que falharam). */
  onlyFailures?: boolean;
}

export function limiter(db: DB, o: LimitOptions): RequestHandler {
  return rateLimit({
    windowMs: o.windowMs,
    limit: o.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store: new PgStore(db, o.name),
    skipSuccessfulRequests: o.onlyFailures ?? false,
    keyGenerator: (req) => o.key?.(req) ?? ipKeyGenerator(req.ip ?? 'desconhecido'),
    handler: (req, _res, next) => {
      req.log?.warn({ rule: o.name, path: req.path }, 'rate limit atingido');
      next(new HttpError(429, 'rate_limited', o.message));
    },
  });
}
