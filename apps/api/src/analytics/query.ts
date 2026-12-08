import { z } from 'zod';
import type { DB } from '../db.ts';
import { HttpError } from '../errors.ts';
import type { ColumnProfile } from './profile.ts';

/**
 * Consulta descrita em JSON e traduzida para SQL seguro:
 * - nomes de coluna são conferidos contra o esquema do dataset e entram como PARÂMETRO
 *   (caminho JSON em json_extract), nunca concatenados no SQL;
 * - operadores e funções vêm de listas fechadas (enum do zod);
 * - aliases (g, m0, m1…) são gerados pelo próprio código.
 */
export const metricSchema = z.object({
  op: z.enum(['count', 'sum', 'avg', 'min', 'max']),
  column: z.string().min(1).max(200).optional(),
});

export const filterSchema = z.object({
  column: z.string().min(1).max(200),
  op: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'empty', 'not_empty']),
  value: z.union([z.string().max(500), z.number(), z.boolean()]).optional(),
});

export const querySchema = z.object({
  groupBy: z.string().min(1).max(200).optional(),
  dateBucket: z.enum(['day', 'month', 'year']).optional(),
  metrics: z.array(metricSchema).min(1).max(4),
  filters: z.array(filterSchema).max(10).default([]),
  sort: z
    .object({ by: z.string().regex(/^(group|m[0-3])$/), dir: z.enum(['asc', 'desc']) })
    .optional(),
  limit: z.number().int().min(1).max(1000).default(50),
});

export type Query = z.infer<typeof querySchema>;
export type QueryInput = z.input<typeof querySchema>;
export type Row = Record<string, string | number | null>;

export interface QueryResult {
  columns: { key: string; label: string }[];
  rows: Row[];
}

const OP_SQL = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;
const BUCKET_LEN = { day: 10, month: 7, year: 4 } as const;
const METRIC_LABEL = { count: 'Contagem', sum: 'Soma', avg: 'Média', min: 'Mínimo', max: 'Máximo' } as const;

export const jsonPath = (column: string) => `$."${column}"`;

function invalid(message: string): never {
  throw new HttpError(400, 'invalid_query', message);
}

export function buildQuery(datasetId: string, columns: ColumnProfile[], q: Query) {
  const byName = new Map(columns.map((c) => [c.name, c]));
  const col = (name: string) => byName.get(name) ?? invalid(`Coluna inexistente: "${name}".`);

  const select: string[] = [];
  const selectParams: unknown[] = [];
  const resultCols: QueryResult['columns'] = [];

  if (q.groupBy) {
    const g = col(q.groupBy);
    if (q.dateBucket && g.type !== 'date') invalid('Agrupamento por período só vale para colunas de data.');
    select.push(q.dateBucket ? `substr(json_extract(data, ?), 1, ${BUCKET_LEN[q.dateBucket]}) AS g` : 'json_extract(data, ?) AS g');
    selectParams.push(jsonPath(g.name));
    resultCols.push({ key: 'group', label: g.name });
  }

  q.metrics.forEach((m, i) => {
    if (m.op === 'count') {
      if (m.column) {
        col(m.column);
        select.push(`COUNT(json_extract(data, ?)) AS m${i}`);
        selectParams.push(jsonPath(m.column));
      } else select.push(`COUNT(*) AS m${i}`);
    } else {
      if (!m.column) invalid(`A métrica "${m.op}" precisa de uma coluna.`);
      const c = col(m.column);
      const numericOnly = m.op === 'sum' || m.op === 'avg';
      if (numericOnly ? c.type !== 'number' : c.type !== 'number' && c.type !== 'date')
        invalid(`"${METRIC_LABEL[m.op]}" não se aplica à coluna "${c.name}" (${c.type}).`);
      select.push(`${m.op.toUpperCase()}(json_extract(data, ?)) AS m${i}`);
      selectParams.push(jsonPath(c.name));
    }
    resultCols.push({ key: `m${i}`, label: m.column ? `${METRIC_LABEL[m.op]} de ${m.column}` : 'Contagem de linhas' });
  });

  const where: string[] = ['dataset_id = ?'];
  const whereParams: unknown[] = [datasetId];
  for (const f of q.filters) {
    const c = col(f.column);
    const expr = 'json_extract(data, ?)';
    whereParams.push(jsonPath(c.name));
    if (f.op === 'empty') where.push(`${expr} IS NULL`);
    else if (f.op === 'not_empty') where.push(`${expr} IS NOT NULL`);
    else {
      if (f.value === undefined) invalid(`O filtro em "${c.name}" precisa de um valor.`);
      if (f.op === 'contains') {
        where.push(`instr(lower(CAST(${expr} AS TEXT)), lower(?)) > 0`);
        whereParams.push(String(f.value));
      } else {
        where.push(`${expr} ${OP_SQL[f.op]} ?`);
        whereParams.push(coerceValue(f.value, c));
      }
    }
  }

  let sql = `SELECT ${select.join(', ')} FROM dataset_rows WHERE ${where.join(' AND ')}`;
  if (q.groupBy) sql += ' GROUP BY g';
  if (q.sort) {
    if (q.sort.by === 'group' && !q.groupBy) invalid('Não há agrupamento para ordenar.');
    if (q.sort.by !== 'group' && Number(q.sort.by.slice(1)) >= q.metrics.length) invalid('Ordenação por métrica inexistente.');
    sql += ` ORDER BY ${q.sort.by === 'group' ? 'g' : q.sort.by} ${q.sort.dir === 'asc' ? 'ASC' : 'DESC'}`;
  } else if (q.groupBy) sql += ' ORDER BY g ASC';
  sql += ' LIMIT ?';

  return { sql, params: [...selectParams, ...whereParams, q.limit], columns: resultCols };
}

function coerceValue(v: string | number | boolean, c: ColumnProfile): string | number {
  if (c.type === 'number') {
    const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
    if (!Number.isFinite(n)) invalid(`"${v}" não é um número válido para "${c.name}".`);
    return n;
  }
  // JSON true/false vira 1/0 no json_extract do SQLite.
  if (c.type === 'boolean') return v === true || v === 'true' || v === 1 ? 1 : 0;
  return String(v);
}

export function runQuery(db: DB, datasetId: string, columns: ColumnProfile[], q: Query): QueryResult {
  const { sql, params, columns: resultCols } = buildQuery(datasetId, columns, q);
  const raw = db.prepare(sql).all(...(params as (string | number)[])) as Record<string, unknown>[];
  // O SQLite devolve booleanos do JSON como 1/0; o resultado volta como texto legível.
  const groupIsBool = q.groupBy !== undefined && columns.find((c) => c.name === q.groupBy)?.type === 'boolean';
  const rows = raw.map((r) => {
    const out: Row = {};
    if ('g' in r) out.group = groupIsBool && r.g !== null ? (Number(r.g) ? 'true' : 'false') : normalize(r.g);
    q.metrics.forEach((_, i) => (out[`m${i}`] = normalize(r[`m${i}`])));
    return out;
  });
  return { columns: resultCols, rows };
}

const normalize = (v: unknown): string | number | null =>
  v === null || v === undefined ? null : typeof v === 'number' || typeof v === 'bigint' ? Math.round(Number(v) * 1e6) / 1e6 : String(v);
