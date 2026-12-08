import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';

/**
 * Entrada da função serverless na Vercel. A conexão com o banco e as migrações
 * acontecem na primeira requisição de cada instância e são reaproveitadas nas seguintes.
 * Se a inicialização falhar, a próxima requisição tenta de novo.
 */
let ready: Promise<ReturnType<typeof createApp>> | undefined;

async function init() {
  const config = loadConfig();
  const db = await openDatabase({ url: config.DATABASE_URL, path: config.DATABASE_PATH });
  return createApp(db, config);
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    ready ??= init();
    const app = await ready;
    app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    ready = undefined;
    console.error(JSON.stringify({ level: 'error', msg: 'falha ao iniciar a API', err: String(err) }));
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: { code: 'unavailable', message: 'Serviço indisponível. Tente de novo em instantes.' } }));
  }
}
