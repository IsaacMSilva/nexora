import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  DATABASE_PATH: z.string().min(1).default('./data/nexora.db'),
  // Origens aceitas em requisições que alteram dados (proteção contra CSRF).
  APP_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:3333')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(100).default(10),
  MAX_ROWS: z.coerce.number().int().min(100).max(1_000_000).default(100_000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Pasta com o build do front-end; quando existe, a API também serve o site.
  WEB_DIST: z.string().optional(),
});

export type Config = z.infer<typeof schema> & { cookieSecure: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${issues}`);
  }
  const c = parsed.data;
  return { ...c, cookieSecure: c.COOKIE_SECURE ?? c.NODE_ENV === 'production' };
}
