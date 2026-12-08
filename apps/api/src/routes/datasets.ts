import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { DB } from '../db.ts';
import { HttpError, notFound } from '../errors.ts';
import { currentUser } from '../middleware/auth.ts';
import { limiter } from '../middleware/rateLimit.ts';
import { parseFile } from '../analytics/csv.ts';
import { assertFileContent, isSpreadsheet } from '../analytics/spreadsheet.ts';
import type { ColumnProfile } from '../analytics/profile.ts';
import { querySchema, runQuery, type QueryResult } from '../analytics/query.ts';

export interface DatasetRecord {
  id: string;
  name: string;
  filename: string;
  rowCount: number;
  columns: ColumnProfile[];
  createdAt: string;
}

interface DatasetRow {
  id: string;
  name: string;
  filename: string;
  row_count: number;
  columns: ColumnProfile[] | string;
  created_at: Date | string;
}

const toRecord = (r: DatasetRow): DatasetRecord => ({
  id: r.id,
  name: r.name,
  filename: r.filename,
  rowCount: Number(r.row_count),
  columns: typeof r.columns === 'string' ? JSON.parse(r.columns) : r.columns,
  createdAt: new Date(r.created_at).toISOString(),
});

const uuid = z.string().uuid();

/** Busca um dataset garantindo que pertence ao usuário (404 em vez de 403 para não revelar que existe). */
export async function getOwnedDataset(db: DB, userId: number, id: string): Promise<DatasetRecord> {
  if (!uuid.safeParse(id).success) throw notFound('Dataset');
  const row = await db.one<DatasetRow>('SELECT * FROM datasets WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!row) throw notFound('Dataset');
  return toRecord(row);
}

const renameSchema = z.object({ name: z.string().trim().min(1).max(120) });
const pageSchema = z.object({
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** Evita injeção de fórmulas ao abrir o CSV no Excel/Planilhas (=, +, -, @ no início da célula). */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && typeof v !== 'number') s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * O multer pode entregar o nome do arquivo com os bytes UTF-8 lidos como latin1
 * ("relatÃ³rio.xlsx"). Só corrige quando a releitura em UTF-8 é válida.
 */
export function fixFilename(name: string): string {
  if (/[^\x00-\xff]/.test(name)) return name;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('�') ? name : decoded;
}

/** Remove caracteres de controle e separadores de caminho do nome guardado (o arquivo em si nunca vai para o disco). */
const safeName = (name: string) => name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim().slice(0, 200) || 'arquivo';

export function toCsv(result: QueryResult): string {
  const lines = [result.columns.map((c) => csvCell(c.label)).join(',')];
  for (const row of result.rows) lines.push(result.columns.map((c) => csvCell(row[c.key])).join(','));
  return lines.join('\r\n') + '\r\n';
}

// Linhas gravadas por comando: poucas idas ao banco mesmo com 100 mil linhas.
const INSERT_CHUNK = 2000;

export function datasetRoutes(db: DB, config: Config) {
  const router = Router();
  const test = config.NODE_ENV === 'test';
  const byUser = (req: Express.Request) => `usuario:${req.user?.id}`;
  const uploadLimit = limiter(db, { name: 'upload', windowMs: 60 * 60_000, limit: test ? 1000 : 30, key: byUser, message: 'Limite de envios por hora atingido. Tente mais tarde.' });
  const queryLimit = limiter(db, { name: 'query', windowMs: 10 * 60_000, limit: test ? 1000 : 600, key: byUser, message: 'Muitas consultas seguidas. Aguarde alguns minutos.' });

  const upload = multer({
    storage: multer.memoryStorage(), // o arquivo fica só na memória e é descartado depois da leitura
    limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5, fieldSize: 1024, parts: 7 },
    fileFilter: (_req, file, cb) => {
      if (/\.(csv|tsv|txt)$/i.test(file.originalname) || isSpreadsheet(file.originalname)) cb(null, true);
      else cb(new HttpError(400, 'invalid_file', 'Envie uma planilha do Excel (.xlsx, .xls, .xlsb, .xlsm), do LibreOffice (.ods) ou um arquivo .csv, .tsv ou .txt.'));
    },
  });

  router.get('/limits', (_req, res) => {
    res.json({ maxUploadMb: config.MAX_UPLOAD_MB, maxRows: config.MAX_ROWS });
  });

  router.get('/', async (req, res) => {
    const rows = await db.query<DatasetRow>('SELECT * FROM datasets WHERE user_id = $1 ORDER BY created_at DESC', [currentUser(req).id]);
    res.json({ datasets: rows.map(toRecord).map(({ columns, ...d }) => ({ ...d, columnCount: columns.length })) });
  });

  router.post('/', uploadLimit, upload.single('file'), async (req, res) => {
    const user = currentUser(req);
    if (!req.file) throw new HttpError(400, 'missing_file', 'Selecione uma planilha ou um arquivo CSV.');
    // Teto por conta para o armazenamento não ser esgotado por um único usuário.
    const count = await db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM datasets WHERE user_id = $1', [user.id]);
    if (Number(count?.n) >= config.MAX_DATASETS) {
      throw new HttpError(400, 'limit_reached', `Limite de ${config.MAX_DATASETS} datasets por conta. Exclua algum para enviar outro.`);
    }
    const filename = safeName(fixFilename(req.file.originalname));
    assertFileContent(req.file.buffer, filename);
    const { columns, rows, sheet } = parseFile(req.file.buffer, filename, config.MAX_ROWS);
    const name = (typeof req.body?.name === 'string' && req.body.name.trim()) || filename.replace(/\.[^.]+$/, '');
    const id = randomUUID();

    await db.transaction(async (tx) => {
      await tx.query('INSERT INTO datasets (id, user_id, name, filename, row_count, columns) VALUES ($1, $2, $3, $4, $5, $6)', [
        id, user.id, name.slice(0, 120), filename, rows.length, JSON.stringify(columns),
      ]);
      for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
        await tx.query(
          `INSERT INTO dataset_rows (dataset_id, idx, data)
           SELECT $1, $2 + (t.ord - 1)::int, t.elem FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS t(elem, ord)`,
          [id, start, JSON.stringify(rows.slice(start, start + INSERT_CHUNK))],
        );
      }
    });
    req.log?.info({ datasetId: id, rows: rows.length, columns: columns.length, sheet }, 'dataset importado');
    res.status(201).json({ dataset: await getOwnedDataset(db, user.id, id) });
  });

  router.get('/:id', async (req, res) => {
    res.json({ dataset: await getOwnedDataset(db, currentUser(req).id, req.params.id) });
  });

  router.patch('/:id', async (req, res) => {
    const user = currentUser(req);
    await getOwnedDataset(db, user.id, req.params.id);
    const { name } = renameSchema.parse(req.body);
    await db.query('UPDATE datasets SET name = $1 WHERE id = $2 AND user_id = $3', [name, req.params.id, user.id]);
    res.json({ dataset: await getOwnedDataset(db, user.id, req.params.id) });
  });

  router.delete('/:id', async (req, res) => {
    const user = currentUser(req);
    await getOwnedDataset(db, user.id, req.params.id);
    await db.query('DELETE FROM datasets WHERE id = $1 AND user_id = $2', [req.params.id, user.id]);
    res.status(204).end();
  });

  router.get('/:id/rows', async (req, res) => {
    const ds = await getOwnedDataset(db, currentUser(req).id, req.params.id);
    const { offset, limit } = pageSchema.parse(req.query);
    const rows = await db.query<{ data: Record<string, unknown> }>(
      'SELECT data FROM dataset_rows WHERE dataset_id = $1 AND idx >= $2 ORDER BY idx LIMIT $3',
      [ds.id, offset, limit],
    );
    // O JSONB do Postgres não guarda a ordem das chaves; devolve na ordem das colunas.
    const names = ds.columns.map((c) => c.name);
    res.json({ total: ds.rowCount, offset, limit, rows: rows.map((r) => Object.fromEntries(names.map((n) => [n, r.data[n] ?? null]))) });
  });

  router.post('/:id/query', queryLimit, async (req, res) => {
    const ds = await getOwnedDataset(db, currentUser(req).id, String(req.params.id));
    const query = querySchema.parse(req.body);
    const result = await runQuery(db, ds.id, ds.columns, query);
    if (req.query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nexora-consulta.csv"');
      res.send('﻿' + toCsv(result));
      return;
    }
    res.json(result);
  });

  return router;
}
