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

function invalid(message: string): never {
  throw new HttpError(400, 'invalid_query', message);
}

/** Lista de parâmetros que devolve o marcador ($1, $2…) de cada valor adicionado. */
class Params {
  readonly values: unknown[] = [];
  add(v: unknown) {
    this.values.push(v);
    return `$${this.values.length}`;
  }
}

/**
 * Valor de uma coluna do JSON já no tipo certo. O nome da coluna entra como PARÂMETRO
 * (data ->> $n); o tipo vem do esquema salvo, nunca do usuário.
 * Datas ficam como texto ISO (AAAA-MM-DD…), que já ordena corretamente.
 */
function valueExpr(c: ColumnProfile, p: Params) {
  const raw = `(data ->> ${p.add(c.name)}::text)`;
  if (c.type === 'number') return `${raw}::float8`;
  if (c.type === 'boolean') return `${raw}::boolean`;
  return raw;
}

export function buildQuery(datasetId: string, columns: ColumnProfile[], q: Query) {
  const byName = new Map(columns.map((c) => [c.name, c]));
  const col = (name: string) => byName.get(name) ?? invalid(`Coluna inexistente: "${name}".`);

  const p = new Params();
  const select: string[] = [];
  const resultCols: QueryResult['columns'] = [];

  if (q.groupBy) {
    const g = col(q.groupBy);
    if (q.dateBucket && g.type !== 'date') invalid('Agrupamento por período só vale para colunas de data.');
    const expr = valueExpr(g, p);
    // Booleanos voltam como 'true'/'false' para ficarem legíveis no gráfico.
    select.push(q.dateBucket ? `left(${expr}, ${BUCKET_LEN[q.dateBucket]}) AS g` : g.type === 'boolean' ? `${expr}::text AS g` : `${expr} AS g`);
    resultCols.push({ key: 'group', label: g.name });
  }

  q.metrics.forEach((m, i) => {
    if (m.op === 'count') {
      if (m.column) select.push(`COUNT(${valueExpr(col(m.column), p)})::int AS m${i}`);
      else select.push(`COUNT(*)::int AS m${i}`);
    } else {
      if (!m.column) invalid(`A métrica "${m.op}" precisa de uma coluna.`);
      const c = col(m.column);
      const numericOnly = m.op === 'sum' || m.op === 'avg';
      if (numericOnly ? c.type !== 'number' : c.type !== 'number' && c.type !== 'date')
        invalid(`"${METRIC_LABEL[m.op]}" não se aplica à coluna "${c.name}" (${c.type}).`);
      select.push(`${m.op.toUpperCase()}(${valueExpr(c, p)}) AS m${i}`);
    }
    resultCols.push({ key: `m${i}`, label: m.column ? `${METRIC_LABEL[m.op]} de ${m.column}` : 'Contagem de linhas' });
  });

  const where: string[] = [`dataset_id = ${p.add(datasetId)}`];
  for (const f of q.filters) {
    const c = col(f.column);
    if (f.op === 'empty' || f.op === 'not_empty') {
      where.push(`(data ->> ${p.add(c.name)}::text) IS ${f.op === 'empty' ? '' : 'NOT '}NULL`);
      continue;
    }
    if (f.value === undefined) invalid(`O filtro em "${c.name}" precisa de um valor.`);
    if (f.op === 'contains') {
      where.push(`strpos(lower(data ->> ${p.add(c.name)}::text), lower(${p.add(String(f.value))}::text)) > 0`);
    } else {
      const expr = valueExpr(c, p);
      where.push(`${expr} ${OP_SQL[f.op]} ${p.add(coerceValue(f.value, c))}`);
    }
  }

  let sql = `SELECT ${select.join(', ')} FROM dataset_rows WHERE ${where.join(' AND ')}`;
  if (q.groupBy) sql += ' GROUP BY 1';
  if (q.sort) {
    if (q.sort.by === 'group' && !q.groupBy) invalid('Não há agrupamento para ordenar.');
    if (q.sort.by !== 'group' && Number(q.sort.by.slice(1)) >= q.metrics.length) invalid('Ordenação por métrica inexistente.');
    // Vazios primeiro no crescente e por último no decrescente, como em planilhas.
    sql += ` ORDER BY ${q.sort.by === 'group' ? 'g' : q.sort.by} ${q.sort.dir === 'asc' ? 'ASC NULLS FIRST' : 'DESC NULLS LAST'}`;
  } else if (q.groupBy) sql += ' ORDER BY g ASC NULLS FIRST';
  sql += ` LIMIT ${p.add(q.limit)}`;

  return { sql, params: p.values, columns: resultCols };
}

function coerceValue(v: string | number | boolean, c: ColumnProfile): string | number | boolean {
  if (c.type === 'number') {
    const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
    if (!Number.isFinite(n)) invalid(`"${v}" não é um número válido para "${c.name}".`);
    return n;
  }
  if (c.type === 'boolean') return v === true || v === 'true' || v === 1;
  return String(v);
}

export async function runQuery(db: DB, datasetId: string, columns: ColumnProfile[], q: Query): Promise<QueryResult> {
  const { sql, params, columns: resultCols } = buildQuery(datasetId, columns, q);
  const raw = await db.query(sql, params);
  const rows = raw.map((r) => {
    const out: Row = {};
    if ('g' in r) out.group = normalize(r.g);
    q.metrics.forEach((_, i) => (out[`m${i}`] = normalize(r[`m${i}`])));
    return out;
  });
  return { columns: resultCols, rows };
}

const normalize = (v: unknown): string | number | null =>
  v === null || v === undefined ? null : typeof v === 'number' || typeof v === 'bigint' ? Math.round(Number(v) * 1e6) / 1e6 : String(v);
