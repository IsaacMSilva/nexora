import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../config.ts';
import { transaction, type DB } from '../db.ts';
import { HttpError, notFound } from '../errors.ts';
import { currentUser } from '../middleware/auth.ts';
import { parseFile } from '../analytics/csv.ts';
import { isSpreadsheet } from '../analytics/spreadsheet.ts';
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
  columns: string;
  created_at: string;
}

const toRecord = (r: DatasetRow): DatasetRecord => ({
  id: r.id,
  name: r.name,
  filename: r.filename,
  rowCount: Number(r.row_count),
  columns: JSON.parse(r.columns),
  createdAt: r.created_at,
});

/** Busca um dataset garantindo que pertence ao usuário (404 em vez de 403 para não revelar que existe). */
export function getOwnedDataset(db: DB, userId: number, id: string): DatasetRecord {
  const row = db.prepare('SELECT * FROM datasets WHERE id = ? AND user_id = ?').get(id, userId) as DatasetRow | undefined;
  if (!row) throw notFound('Dataset');
  return toRecord(row);
}

const renameSchema = z.object({ name: z.string().trim().min(1).max(120) });
const pageSchema = z.object({
  offset: z.coerce.number().int().min(0).default(0),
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

export function toCsv(result: QueryResult): string {
  const lines = [result.columns.map((c) => csvCell(c.label)).join(',')];
  for (const row of result.rows) lines.push(result.columns.map((c) => csvCell(row[c.key])).join(','));
  return lines.join('\r\n') + '\r\n';
}

export function datasetRoutes(db: DB, config: Config) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (/\.(csv|tsv|txt)$/i.test(file.originalname) || isSpreadsheet(file.originalname)) cb(null, true);
      else cb(new HttpError(400, 'invalid_file', 'Envie uma planilha do Excel (.xlsx, .xls, .xlsb, .xlsm), do LibreOffice (.ods) ou um arquivo .csv, .tsv ou .txt.'));
    },
  });

  router.get('/', (req, res) => {
    const rows = db
      .prepare('SELECT * FROM datasets WHERE user_id = ? ORDER BY created_at DESC')
      .all(currentUser(req).id) as unknown as DatasetRow[];
    res.json({ datasets: rows.map(toRecord).map(({ columns, ...d }) => ({ ...d, columnCount: columns.length })) });
  });

  router.post('/', upload.single('file'), (req, res) => {
    const user = currentUser(req);
    if (!req.file) throw new HttpError(400, 'missing_file', 'Selecione uma planilha ou um arquivo CSV.');
    req.file.originalname = fixFilename(req.file.originalname);
    const { columns, rows, sheet } = parseFile(req.file.buffer, req.file.originalname, config.MAX_ROWS);
    const filename = req.file.originalname.slice(0, 200);
    const name = (typeof req.body?.name === 'string' && req.body.name.trim()) || filename.replace(/\.[^.]+$/, '');
    const id = randomUUID();

    transaction(db, () => {
      db.prepare('INSERT INTO datasets (id, user_id, name, filename, row_count, columns) VALUES (?, ?, ?, ?, ?, ?)').run(
        id, user.id, name.slice(0, 120), filename, rows.length, JSON.stringify(columns),
      );
      const insert = db.prepare('INSERT INTO dataset_rows (dataset_id, idx, data) VALUES (?, ?, ?)');
      rows.forEach((r, i) => insert.run(id, i, JSON.stringify(r)));
    });
    req.log?.info({ datasetId: id, rows: rows.length, columns: columns.length, sheet }, 'dataset importado');
    res.status(201).json({ dataset: getOwnedDataset(db, user.id, id) });
  });

  router.get('/:id', (req, res) => {
    res.json({ dataset: getOwnedDataset(db, currentUser(req).id, req.params.id) });
  });

  router.patch('/:id', (req, res) => {
    const user = currentUser(req);
    getOwnedDataset(db, user.id, req.params.id);
    const { name } = renameSchema.parse(req.body);
    db.prepare('UPDATE datasets SET name = ? WHERE id = ?').run(name, req.params.id);
    res.json({ dataset: getOwnedDataset(db, user.id, req.params.id) });
  });

  router.delete('/:id', (req, res) => {
    const user = currentUser(req);
    getOwnedDataset(db, user.id, req.params.id);
    db.prepare('DELETE FROM datasets WHERE id = ?').run(req.params.id);
    res.status(204).end();
  });

  router.get('/:id/rows', (req, res) => {
    const ds = getOwnedDataset(db, currentUser(req).id, req.params.id);
    const { offset, limit } = pageSchema.parse(req.query);
    const rows = db
      .prepare('SELECT data FROM dataset_rows WHERE dataset_id = ? AND idx >= ? ORDER BY idx LIMIT ?')
      .all(ds.id, offset, limit) as { data: string }[];
    res.json({ total: ds.rowCount, offset, limit, rows: rows.map((r) => JSON.parse(r.data)) });
  });

  router.post('/:id/query', (req, res) => {
    const ds = getOwnedDataset(db, currentUser(req).id, req.params.id);
    const query = querySchema.parse(req.body);
    const result = runQuery(db, ds.id, ds.columns, query);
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
