import { useId } from 'react';
import type { Cell, ChartKind, ColumnProfile, QueryResult } from '../types';
import { cell, num, short } from '../format';
import { CountUp } from './ui';

export const SERIES = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)'];

const value = (v: Cell) => (typeof v === 'number' ? v : Number(v) || 0);
const MONTHS = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
/** Rótulo legível: "2025-03" vira "mar. 2025" e "2025-03-14" vira "14/03/2025". */
export const label = (v: Cell) => {
  if (v === null) return '(vazio)';
  const s = String(v);
  let m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
};

/** Gráficos usam a primeira métrica; a tabela mostra todas. */
export function ResultChart({ kind, result }: { kind: ChartKind; result: QueryResult }) {
  if (result.rows.length === 0) return <p className="muted chart-empty">Nenhuma linha corresponde aos filtros.</p>;
  const hasGroup = result.columns[0]?.key === 'group';
  if (kind === 'kpi' || !hasGroup) return <Kpi result={result} />;
  if (kind === 'table') return <ResultTable result={result} />;
  const points = result.rows.map((r) => ({ label: label(r.group ?? null), value: value(r.m0 ?? null) }));
  const metric = result.columns[1]?.label ?? '';
  if (kind === 'line') return <LineChart points={points} metric={metric} />;
  if (kind === 'donut') return <Donut points={points} metric={metric} />;
  return <BarChart points={points} metric={metric} />;
}

export function BarChart({ points, metric }: { points: { label: string; value: number }[]; metric: string }) {
  const max = Math.max(...points.map((p) => Math.abs(p.value)), 1);
  return (
    <figure className="bars" aria-label={`Gráfico de barras: ${metric}`}>
      {points.map((p, i) => (
        <div className="bar-row" key={i} style={{ animationDelay: `${Math.min(i, 20) * 35}ms` }}>
          <span className="bar-label" title={p.label}>{p.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(Math.abs(p.value) / max) * 100}%`, animationDelay: `${Math.min(i, 20) * 35}ms` }} />
          </span>
          <span className="bar-value">{short(p.value)}</span>
        </div>
      ))}
    </figure>
  );
}

export function LineChart({ points, metric }: { points: { label: string; value: number }[]; metric: string }) {
  const id = useId();
  const W = 600, H = 200, P = 8;
  const vals = points.map((p) => p.value);
  const min = Math.min(0, ...vals), max = Math.max(...vals, min + 1);
  const x = (i: number) => (points.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (points.length - 1));
  const y = (v: number) => H - P - ((v - min) / (max - min)) * (H - 2 * P);
  const line = points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ');
  const area = `${x(0)},${H - P} ${line} ${x(points.length - 1)},${H - P}`;
  const ticks = points.length <= 6 ? points.map((_, i) => i) : [0, Math.floor((points.length - 1) / 2), points.length - 1];
  return (
    <figure className="line" aria-label={`Gráfico de linha: ${metric}`}>
      <div className="line-scale">
        <span>{short(max)}</span>
        <span>{short(min)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--c1)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--c1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon className="line-area" points={area} fill={`url(#${id})`} />
        <polyline className="line-path" pathLength={1} points={line} fill="none" stroke="var(--c1)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {points.length <= 40 && points.map((p, i) => (
          <circle className="line-dot" key={i} cx={x(i)} cy={y(p.value)} r="4" fill="var(--surface)" stroke="var(--c1)" strokeWidth="2" vectorEffect="non-scaling-stroke"
            style={{ animationDelay: `${300 + (i / Math.max(1, points.length - 1)) * 700}ms` }}>
            <title>{`${p.label}: ${num(p.value)}`}</title>
          </circle>
        ))}
      </svg>
      <div className="line-axis">
        {ticks.map((i) => (
          <span key={i} style={{ left: `${(x(i) / W) * 100}%` }}>{points[i]!.label}</span>
        ))}
      </div>
    </figure>
  );
}

export function Donut({ points, metric }: { points: { label: string; value: number }[]; metric: string }) {
  const mask = useId().replace(/:/g, '');
  const sorted = [...points].filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const head = sorted.slice(0, 5);
  const rest = sorted.slice(5).reduce((a, p) => a + p.value, 0);
  const slices = rest > 0 ? [...head, { label: 'Outros', value: rest }] : head;
  const total = slices.reduce((a, p) => a + p.value, 0);
  if (total === 0) return <p className="muted chart-empty">Sem valores positivos para mostrar em rosca.</p>;
  const R = 52, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <figure className="donut" aria-label={`Gráfico de rosca: ${metric}`}>
      <svg viewBox="0 0 140 140" role="img">
        <defs>
          <mask id={mask}>
            <circle className="donut-reveal" cx="70" cy="70" r={R} fill="none" stroke="#fff" strokeWidth="24" pathLength={1} transform="rotate(-90 70 70)" />
          </mask>
        </defs>
        <g mask={`url(#${mask})`}>
        {slices.map((s, i) => {
          const len = (s.value / total) * C;
          const el = (
            <circle key={i} cx="70" cy="70" r={R} fill="none" stroke={SERIES[i % SERIES.length]} strokeWidth="22"
              strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)">
              <title>{`${s.label}: ${num(s.value)}`}</title>
            </circle>
          );
          offset += len;
          return el;
        })}
        </g>
        <text x="70" y="67" textAnchor="middle" className="donut-total"><CountUp value={total} format={short} /></text>
        <text x="70" y="84" textAnchor="middle" className="donut-caption">total</text>
      </svg>
      <ul className="legend">
        {slices.map((s, i) => (
          <li key={i} style={{ animationDelay: `${200 + i * 60}ms` }}>
            <i style={{ background: SERIES[i % SERIES.length] }} />
            <span title={s.label}>{s.label}</span>
            <b>{Math.round((s.value / total) * 100)}%</b>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export function Kpi({ result }: { result: QueryResult }) {
  const metrics = result.columns.filter((c) => c.key !== 'group');
  const row = result.rows[0] ?? {};
  return (
    <div className="kpis">
      {metrics.map((m) => (
        <div className="kpi" key={m.key}>
          <strong>{typeof row[m.key] === 'number' ? <CountUp value={row[m.key] as number} format={short} /> : cell(row[m.key])}</strong>
          <span>{m.label}</span>
        </div>
      ))}
    </div>
  );
}

export function ResultTable({ result }: { result: QueryResult }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{result.columns.map((c) => <th key={c.key} scope="col" className={c.key === "group" ? undefined : "n"}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {result.rows.map((r, i) => (
            <tr key={i} style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }}>
              {result.columns.map((c) => (
                <td key={c.key} className={typeof r[c.key] === 'number' ? 'n' : undefined}>{c.key === "group" ? label(r[c.key] ?? null) : cell(r[c.key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Forma da distribuição de uma coluna numérica; a mediana aparece como uma linha âmbar. */
export function Histogram({ profile }: { profile: ColumnProfile }) {
  const n = profile.numeric!;
  const peak = Math.max(...n.histogram.map((b) => b.count), 1);
  const span = n.max - n.min || 1;
  // Faixas de valor único (inteiros): a mediana fica no centro da faixa correspondente.
  const discrete = n.histogram.length > 1 && n.histogram.every((b) => b.from === b.to);
  const medianPos = discrete ? ((n.median - n.min + 0.5) / n.histogram.length) * 100 : ((n.median - n.min) / span) * 100;
  return (
    <div className="histo" role="img" aria-label={`Distribuição de ${profile.name}: de ${num(n.min)} a ${num(n.max)}, mediana ${num(n.median)}`}>
      <div className="histo-bars">
        {n.histogram.map((b, i) => (
          <span key={i} style={{ height: `${Math.max(3, (b.count / peak) * 100)}%`, animationDelay: `${i * 18}ms` }} title={`${num(b.from)} a ${num(b.to)}: ${num(b.count)}`} />
        ))}
        <i className="histo-median" style={{ left: `${medianPos}%` }} />
      </div>
      <div className="histo-axis">
        <span>{short(n.min)}</span>
        <span>{short(n.max)}</span>
      </div>
    </div>
  );
}

export function TopValues({ profile }: { profile: ColumnProfile }) {
  const top = profile.top ?? [];
  const max = Math.max(...top.map((t) => t.count), 1);
  return (
    <ul className="tops">
      {top.slice(0, 5).map((t) => (
        <li key={t.value}>
          <span className="tops-bar" style={{ width: `${(t.count / max) * 100}%` }} />
          <span className="tops-label" title={t.value}>{profile.type === 'boolean' ? (t.value === 'true' ? 'sim' : 'não') : t.value}</span>
          <b>{short(t.count)}</b>
        </li>
      ))}
    </ul>
  );
}
