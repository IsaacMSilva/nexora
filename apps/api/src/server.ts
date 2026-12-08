import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { createLogger } from './logger.ts';
import { purgeExpired } from './auth/sessions.ts';

// Servidor tradicional (desenvolvimento e Docker). Na Vercel a entrada é apps/api/src/vercel.ts.
const config = loadConfig();
const logger = createLogger(config);
const db = await openDatabase({ url: config.DATABASE_URL, path: config.DATABASE_PATH });
const app = createApp(db, config);

await purgeExpired(db);
const cleanup = setInterval(() => purgeExpired(db).catch((err) => logger.error({ err }, 'falha na limpeza')), 60 * 60_000);
cleanup.unref();

const server = app.listen(config.PORT, () => {
  logger.info(
    { port: config.PORT, env: config.NODE_ENV, db: config.DATABASE_URL ? 'postgres' : 'pglite' },
    `nexora API em http://localhost:${config.PORT}`,
  );
});

function shutdown(signal: string) {
  logger.info({ signal }, 'encerrando');
  server.close(() => {
    db.close().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
