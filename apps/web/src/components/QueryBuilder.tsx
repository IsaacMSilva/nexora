import type { ColumnProfile, FilterOp, MetricOp, Query } from '../types';
import { Icon } from './ui';

const METRICS: { op: MetricOp; label: string; types: ColumnProfile['type'][] }[] = [
  { op: 'count', label: 'Contar linhas', types: [] },
  { op: 'sum', label: 'Soma', types: ['number'] },
  { op: 'avg', label: 'Média', types: ['number'] },
  { op: 'min', label: 'Mínimo', types: ['number', 'date'] },
  { op: 'max', label: 'Máximo', types: ['number', 'date'] },
];

const FILTERS: { op: FilterOp; label: string; needsValue: boolean; types?: ColumnProfile['type'][] }[] = [
  { op: 'eq', label: 'é igual a', needsValue: true },
  { op: 'neq', label: 'é diferente de', needsValue: true },
  { op: 'contains', label: 'contém', needsValue: true, types: ['string'] },
  { op: 'gt', label: 'é maior que', needsValue: true, types: ['number', 'date'] },
  { op: 'gte', label: 'é maior ou igual a', needsValue: true, types: ['number', 'date'] },
  { op: 'lt', label: 'é menor que', needsValue: true, types: ['number', 'date'] },
  { op: 'lte', label: 'é menor ou igual a', needsValue: true, types: ['number', 'date'] },
  { op: 'empty', label: 'está vazio', needsValue: false },
  { op: 'not_empty', label: 'está preenchido', needsValue: false },
];

export const defaultQuery = (columns: ColumnProfile[]): Query => {
  const group = columns.find((c) => c.type === 'string' && c.distinct <= 50) ?? columns.find((c) => c.type === 'date');
  // A coluna numérica de maior soma costuma ser a medida principal (receita, valor, total…).
  const numeric = columns
    .filter((c) => c.type === 'number' && c.numeric)
    .sort((a, b) => Math.abs(b.numeric!.sum) - Math.abs(a.numeric!.sum))[0];
  return {
    groupBy: group?.name,
    dateBucket: group?.type === 'date' ? 'month' : undefined,
    metrics: [numeric ? { op: 'sum', column: numeric.name } : { op: 'count' }],
    filters: [],
    sort: group?.type === 'date' ? { by: 'group', dir: 'asc' } : { by: 'm0', dir: 'desc' },
    limit: 20,
  };
};

export function QueryBuilder({ columns, query, onChange }: { columns: ColumnProfile[]; query: Query; onChange: (q: Query) => void }) {
  const set = (patch: Partial<Query>) => onChange({ ...query, ...patch });
  const groupCol = columns.find((c) => c.name === query.groupBy);
  const metric = query.metrics[0]!;
  const metricDef = METRICS.find((m) => m.op === metric.op)!;
  const metricCols = columns.filter((c) => metricDef.types.includes(c.type));

  return (
    <div className="qb">
      <fieldset>
        <legend>Medir</legend>
        <div className="qb-row">
          <select aria-label="Métrica" value={metric.op} onChange={(e) => {
            const op = e.target.value as MetricOp;
            const def = METRICS.find((m) => m.op === op)!;
            const col = op === 'count' ? undefined : columns.find((c) => def.types.includes(c.type))?.name;
            set({ metrics: [{ op, column: col }] });
          }}>
            {METRICS.map((m) => (
              <option key={m.op} value={m.op} disabled={m.types.length > 0 && !columns.some((c) => m.types.includes(c.type))}>{m.label}</option>
            ))}
          </select>
          {metric.op !== 'count' && (
            <select aria-label="Coluna medida" value={metric.column ?? ''} onChange={(e) => set({ metrics: [{ op: metric.op, column: e.target.value }] })}>
              {metricCols.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          )}
        </div>
      </fieldset>

      <fieldset>
        <legend>Agrupar por</legend>
        <div className="qb-row">
          <select aria-label="Coluna de agrupamento" value={query.groupBy ?? ''} onChange={(e) => {
            const col = columns.find((c) => c.name === e.target.value);
            set({
              groupBy: col?.name,
              dateBucket: col?.type === 'date' ? 'month' : undefined,
              sort: col ? (col.type === 'date' ? { by: 'group', dir: 'asc' } : { by: 'm0', dir: 'desc' }) : undefined,
            });
          }}>
            <option value="">Sem agrupamento (um total)</option>
            {columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
          {groupCol?.type === 'date' && (
            <select aria-label="Período" value={query.dateBucket ?? 'month'} onChange={(e) => set({ dateBucket: e.target.value as Query['dateBucket'] })}>
              <option value="day">por dia</option>
              <option value="month">por mês</option>
              <option value="year">por ano</option>
            </select>
          )}
        </div>
        {query.groupBy && (<>
          <div className="qb-row">
            <select aria-label="Ordenação" value={`${query.sort?.by ?? 'group'}:${query.sort?.dir ?? 'asc'}`} onChange={(e) => {
              const [by, dir] = e.target.value.split(':') as [string, 'asc' | 'desc'];
              set({ sort: { by, dir } });
            }}>
              <option value="m0:desc">Maior valor primeiro</option>
              <option value="m0:asc">Menor valor primeiro</option>
              <option value="group:asc">Grupos em ordem crescente</option>
              <option value="group:desc">Grupos em ordem decrescente</option>
            </select>
          </div>
          <div className="qb-row">
            <label className="qb-limit">
              até
              <input type="number" min={1} max={1000} value={query.limit} onChange={(e) => set({ limit: Math.min(1000, Math.max(1, Number(e.target.value) || 1)) })} />
              grupos
            </label>
          </div>
        </>)}
      </fieldset>

      <fieldset>
        <legend>Filtrar</legend>
        {query.filters.map((f, i) => {
          const col = columns.find((c) => c.name === f.column)!;
          const def = FILTERS.find((d) => d.op === f.op)!;
          const update = (patch: Partial<typeof f>) => set({ filters: query.filters.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
          return (
            <div className="qb-row qb-filter" key={i}>
              <select aria-label="Coluna do filtro" value={f.column} onChange={(e) => update({ column: e.target.value, op: 'eq', value: '' })}>
                {columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
              <select aria-label="Condição" value={f.op} onChange={(e) => update({ op: e.target.value as FilterOp })}>
                {FILTERS.filter((d) => !d.types || d.types.includes(col.type)).map((d) => <option key={d.op} value={d.op}>{d.label}</option>)}
              </select>
              {def.needsValue && (
                col.type === 'boolean' ? (
                  <select aria-label="Valor" value={String(f.value ?? 'true')} onChange={(e) => update({ value: e.target.value })}>
                    <option value="true">sim</option>
                    <option value="false">não</option>
                  </select>
                ) : (
                  <input aria-label="Valor" type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'} step="any"
                    value={f.value ?? ''} onChange={(e) => update({ value: col.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value })} />
                )
              )}
              <button type="button" className="icon-btn" aria-label="Remover filtro" onClick={() => set({ filters: query.filters.filter((_, j) => j !== i) })}>
                <Icon name="close" size={16} />
              </button>
            </div>
          );
        })}
        <button type="button" className="btn btn-quiet" disabled={query.filters.length >= 10}
          onClick={() => set({ filters: [...query.filters, { column: columns[0]!.name, op: columns[0]!.type === 'boolean' ? 'eq' : 'not_empty', value: columns[0]!.type === 'boolean' ? 'true' : undefined }] })}>
          <Icon name="plus" size={16} /> Adicionar filtro
        </button>
      </fieldset>
    </div>
  );
}

/** Filtros com valor em branco ainda não estão prontos; ficam de fora até serem preenchidos. */
export const readyQuery = (q: Query): Query => ({
  ...q,
  filters: q.filters.filter((f) => ['empty', 'not_empty'].includes(f.op) || (f.value !== undefined && f.value !== '')),
});
