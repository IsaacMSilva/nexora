import type { Cell, ColumnType } from './infer.ts';

export interface NumericStats {
  min: number;
  max: number;
  mean: number;
  median: number;
  stddev: number;
  sum: number;
  histogram: { from: number; to: number; count: number }[];
}

export interface ColumnProfile {
  name: string;
  type: ColumnType;
  filled: number;
  empty: number;
  distinct: number;
  numeric?: NumericStats;
  dateRange?: { min: string; max: string };
  top?: { value: string; count: number }[];
}

const round = (n: number, d = 6) => Math.round(n * 10 ** d) / 10 ** d;

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/**
 * Histograma com regra de Sturges (k = ⌈log2 n⌉ + 1), limitado a 4–20 faixas.
 * Inteiros com amplitude pequena (até 20 valores possíveis) ganham uma faixa por valor,
 * para não aparecerem faixas vazias entre 1, 2, 3…
 */
export function histogram(sorted: number[]): NumericStats['histogram'] {
  const n = sorted.length;
  if (n === 0) return [];
  const min = sorted[0]!, max = sorted[n - 1]!;
  if (min === max) return [{ from: min, to: max, count: n }];
  if (max - min < 20 && sorted.every(Number.isInteger)) {
    const bins = Array.from({ length: max - min + 1 }, (_, i) => ({ from: min + i, to: min + i, count: 0 }));
    for (const v of sorted) bins[v - min]!.count++;
    return bins;
  }
  const k = Math.min(20, Math.max(4, Math.ceil(Math.log2(n)) + 1));
  const width = (max - min) / k;
  const bins = Array.from({ length: k }, (_, i) => ({ from: round(min + i * width), to: round(min + (i + 1) * width), count: 0 }));
  for (const v of sorted) bins[Math.min(k - 1, Math.floor((v - min) / width))]!.count++;
  return bins;
}

export function numericStats(values: number[]): NumericStats | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / sorted.length;
  // Desvio padrão amostral (n − 1); com um único valor é 0.
  const variance = sorted.length > 1 ? sorted.reduce((a, v) => a + (v - mean) ** 2, 0) / (sorted.length - 1) : 0;
  return {
    min: sorted[0]!,
    max: sorted[sorted.length - 1]!,
    mean: round(mean),
    median: round(quantile(sorted, 0.5)),
    stddev: round(Math.sqrt(variance)),
    sum: round(sum),
    histogram: histogram(sorted),
  };
}

export function profileColumn(name: string, type: ColumnType, cells: Cell[]): ColumnProfile {
  const filled = cells.filter((c): c is Exclude<Cell, null> => c !== null);
  const counts = new Map<string, number>();
  for (const c of filled) counts.set(String(c), (counts.get(String(c)) ?? 0) + 1);

  const profile: ColumnProfile = { name, type, filled: filled.length, empty: cells.length - filled.length, distinct: counts.size };

  if (type === 'number') profile.numeric = numericStats(filled as number[]);
  if (type === 'date' && filled.length) {
    const sorted = (filled as string[]).slice().sort();
    profile.dateRange = { min: sorted[0]!, max: sorted[sorted.length - 1]! };
  }
  if (type === 'string' || type === 'boolean') {
    profile.top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([value, count]) => ({ value, count }));
  }
  return profile;
}
