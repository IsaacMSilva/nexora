import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { createLogger } from './logger.ts';
import { purgeExpiredSessions } from './auth/sessions.ts';

const config = loadConfig();
const logger = createLogger(config);
const db = openDatabase(config.DATABASE_PATH);
const app = createApp(db, config);

purgeExpiredSessions(db);
const cleanup = setInterval(() => purgeExpiredSessions(db), 60 * 60_000);
cleanup.unref();

const server = app.listen(config.PORT, () => {
  logger.info({ port: config.PORT, env: config.NODE_ENV }, `nexora API em http://localhost:${config.PORT}`);
});

function shutdown(signal: string) {
  logger.info({ signal }, 'encerrando');
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
