import express from 'express';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Config } from './config.ts';
import type { DB } from './db.ts';
import { errorHandler, notFoundHandler } from './errors.ts';
import { createLogger } from './logger.ts';
import { loadUser, requireAuth } from './middleware/auth.ts';
import { checkOrigin } from './middleware/origin.ts';
import { sessionCookieName } from './auth/sessions.ts';
import { authRoutes } from './routes/auth.ts';
import { datasetRoutes } from './routes/datasets.ts';
import { dashboardRoutes } from './routes/dashboards.ts';

export function createApp(db: DB, config: Config) {
  const app = express();
  const logger = createLogger(config);

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // atrás de proxy reverso (Docker, Render, Fly): IP real para o rate limit
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"], // estilos inline dos gráficos SVG
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          // Só força HTTPS quando o app roda atrás de HTTPS; em http://localhost isso quebraria o site.
          upgradeInsecureRequests: config.cookieSecure ? [] : null,
        },
      },
      strictTransportSecurity: config.cookieSecure ? { maxAge: 63_072_000, includeSubDomains: true } : false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  // Recursos do navegador que o app não usa ficam desligados para qualquer script.
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
    next();
  });
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      // Uma linha por requisição com o essencial; sem cabeçalhos, cookies ou corpo.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  // Respostas da API têm dados da conta: nenhum cache (navegador, proxy ou CDN) deve guardá-las.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', checkOrigin(config.APP_ORIGINS), loadUser(db, sessionCookieName(config.cookieSecure)));

  app.get('/api/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ status: 'ok' });
  });
  app.use('/api/auth', authRoutes(db, config));
  app.use('/api/datasets', requireAuth, datasetRoutes(db, config));
  app.use('/api/dashboards', requireAuth, dashboardRoutes(db));
  app.use('/api', notFoundHandler);

  // Em produção a própria API serve o front-end compilado (uma única origem, sem CORS).
  if (config.WEB_DIST && existsSync(config.WEB_DIST)) {
    const dist = resolve(config.WEB_DIST);
    // Servidor único (Docker): limite em memória basta para frear varreduras e excesso de requisições.
    const pages = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false });
    app.use(pages, express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, pages, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
