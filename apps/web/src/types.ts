export type ColumnType = 'number' | 'date' | 'boolean' | 'string';

export interface User {
  id: number;
  email: string;
  name: string;
}

export interface ColumnProfile {
  name: string;
  type: ColumnType;
  filled: number;
  empty: number;
  distinct: number;
  numeric?: {
    min: number;
    max: number;
    mean: number;
    median: number;
    stddev: number;
    sum: number;
    histogram: { from: number; to: number; count: number }[];
  };
  dateRange?: { min: string; max: string };
  top?: { value: string; count: number }[];
}

export interface DatasetSummary {
  id: string;
  name: string;
  filename: string;
  rowCount: number;
  columnCount: number;
  createdAt: string;
}

export interface Dataset extends Omit<DatasetSummary, 'columnCount'> {
  columns: ColumnProfile[];
}

export type MetricOp = 'count' | 'sum' | 'avg' | 'min' | 'max';
export type FilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'empty' | 'not_empty';

export interface Query {
  groupBy?: string;
  dateBucket?: 'day' | 'month' | 'year';
  metrics: { op: MetricOp; column?: string }[];
  filters: { column: string; op: FilterOp; value?: string | number }[];
  sort?: { by: string; dir: 'asc' | 'desc' };
  limit: number;
}

export type Cell = string | number | null;
export interface QueryResult {
  columns: { key: string; label: string }[];
  rows: Record<string, Cell>[];
}

export type ChartKind = 'bar' | 'line' | 'donut' | 'table' | 'kpi';

export interface DashboardSummary {
  id: string;
  name: string;
  description: string;
  widgetCount: number;
  updatedAt: string;
}

export interface Widget {
  id: string;
  datasetId: string;
  datasetName?: string;
  title: string;
  chart: ChartKind;
  query: Query;
  result?: QueryResult;
  error?: string;
}

export interface Dashboard extends Omit<DashboardSummary, 'widgetCount'> {
  widgets: Widget[];
}
