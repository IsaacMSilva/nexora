import { pino } from 'pino';
import type { Config } from './config.ts';

export const createLogger = (config: Config) =>
  pino({
    level: config.NODE_ENV === 'test' ? 'silent' : config.LOG_LEVEL,
    // Nunca registra cookies nem senhas.
    redact: ['req.headers.cookie', 'res.headers["set-cookie"]', '*.password'],
  });
