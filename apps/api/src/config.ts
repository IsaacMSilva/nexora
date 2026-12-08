import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  // Postgres (Neon na Vercel). Sem ela, o app usa o PGlite gravando em DATABASE_PATH.
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'precisa começar com postgres://')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  DATABASE_PATH: z.string().min(1).default('./data/pg'),
  // Definida automaticamente pela Vercel; lá o banco local não persiste, então DATABASE_URL é obrigatória.
  VERCEL: z.string().optional(),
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
  // Padrão 10 MB; na Vercel 4 MB, porque funções serverless recebem no máximo 4,5 MB por requisição.
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(100).optional(),
  MAX_ROWS: z.coerce.number().int().min(100).max(1_000_000).default(100_000),
  MAX_DATASETS: z.coerce.number().int().min(1).max(10_000).default(50),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Pasta com o build do front-end; quando existe, a API também serve o site.
  WEB_DIST: z.string().optional(),
});

export type Config = Omit<z.infer<typeof schema>, 'MAX_UPLOAD_MB'> & { MAX_UPLOAD_MB: number; cookieSecure: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${issues}`);
  }
  const c = parsed.data;
  if (c.VERCEL && !c.DATABASE_URL) throw new Error('Configuração inválida: DATABASE_URL é obrigatória na Vercel.');
  return {
    ...c,
    MAX_UPLOAD_MB: c.MAX_UPLOAD_MB ?? (c.VERCEL ? 4 : 10),
    // Na Vercel tudo é HTTPS: cookies Secure, HSTS e upgrade-insecure-requests ficam ligados.
    cookieSecure: c.COOKIE_SECURE ?? (c.NODE_ENV === 'production' || !!c.VERCEL),
  };
}
