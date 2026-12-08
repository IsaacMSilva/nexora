// Monta o pacote da Vercel no formato "Build Output API" (.vercel/output):
//   static/            o front-end compilado pelo Vite (servido pela CDN da Vercel)
//   functions/api.func  a API Express empacotada num único arquivo (uma função serverless)
//   config.json        rotas e cabeçalhos de segurança
// Uso: node scripts/build-vercel.mjs   (a Vercel roda isso via vercel.json)
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const OUT = '.vercel/output';
const FUNC = `${OUT}/functions/api.func`;
const REGION = 'gru1'; // São Paulo, perto do banco Neon (sa-east-1) e de quem usa o app no Brasil

rmSync(OUT, { recursive: true, force: true });

execSync('npm run build --workspace apps/web', { stdio: 'inherit' });
cpSync('apps/web/dist', `${OUT}/static`, { recursive: true });

mkdirSync(FUNC, { recursive: true });
await build({
  entryPoints: ['apps/api/src/vercel.ts'],
  outfile: `${FUNC}/index.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: false,
  sourcemap: false,
  legalComments: 'none',
  // PGlite só é usado sem DATABASE_URL (dev/Docker); pg-native é opcional e não é usado.
  external: ['@electric-sql/pglite', 'pg-native'],
  // Algumas dependências ainda são CommonJS e chamam require().
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
writeFileSync(`${FUNC}/package.json`, JSON.stringify({ type: 'module' }));
writeFileSync(
  `${FUNC}/.vc-config.json`,
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      maxDuration: 60,
      memory: 1024,
      regions: [REGION],
    },
    null,
    2,
  ),
);

// Mesma política da API (helmet), aplicada também às páginas e arquivos servidos pela CDN.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

const security = {
  'Content-Security-Policy': CSP,
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

writeFileSync(
  `${OUT}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        // Força HTTPS e cabeçalhos de segurança em tudo.
        { src: '/(.*)', headers: security, continue: true },
        // Arquivos com hash no nome nunca mudam: cache longo.
        { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
        // Toda a API vai para a função.
        { src: '/api(?:/.*)?', dest: '/api' },
        { handle: 'filesystem' },
        // Rotas do React (ex.: /datasets/123) recebem o index.html.
        { src: '/(.*)', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);
console.log('Pacote da Vercel pronto em', OUT);
