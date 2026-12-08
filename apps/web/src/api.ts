import type { Dashboard, DashboardSummary, Dataset, DatasetSummary, Query, QueryResult, User, Widget, ChartKind } from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues: { path: string; message: string }[];
  constructor(status: number, code: string, message: string, issues: { path: string; message: string }[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

/** Avisado quando a sessão expira, para o app voltar à tela de login. */
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, 'network', 'Sem conexão com o servidor. Verifique se a API está rodando.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized();
    const e = data.error ?? {};
    // Respostas que não vêm da API (ex.: arquivo grande demais barrado pela hospedagem) também ganham texto claro.
    const fallback =
      res.status === 413 ? 'Arquivo grande demais para enviar.'
      : res.status === 429 ? 'Muitas requisições seguidas. Aguarde um pouco.'
      : res.status >= 500 ? 'O servidor não respondeu como esperado. Tente de novo em instantes.'
      : `Erro ${res.status}`;
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? fallback, e.issues);
  }
  return data as T;
}

export const api = {
  me: () => request<{ user: User }>('GET', '/auth/me'),
  login: (email: string, password: string) => request<{ user: User }>('POST', '/auth/login', { email, password }),
  register: (name: string, email: string, password: string, website = '') =>
    request<{ user: User }>('POST', '/auth/register', { name, email, password, website }),
  logout: () => request<void>('POST', '/auth/logout'),
  logoutAll: () => request<void>('POST', '/auth/logout-all'),
  limits: () => request<{ maxUploadMb: number; maxRows: number }>('GET', '/datasets/limits'),

  datasets: () => request<{ datasets: DatasetSummary[] }>('GET', '/datasets'),
  dataset: (id: string) => request<{ dataset: Dataset }>('GET', `/datasets/${id}`),
  uploadDataset: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ dataset: Dataset }>('POST', '/datasets', form);
  },
  renameDataset: (id: string, name: string) => request<{ dataset: Dataset }>('PATCH', `/datasets/${id}`, { name }),
  deleteDataset: (id: string) => request<void>('DELETE', `/datasets/${id}`),
  rows: (id: string, offset: number, limit: number) =>
    request<{ total: number; rows: Record<string, unknown>[] }>('GET', `/datasets/${id}/rows?offset=${offset}&limit=${limit}`),
  query: (id: string, q: Query) => request<QueryResult>('POST', `/datasets/${id}/query`, q),
  exportCsv: async (id: string, q: Query) => {
    const res = await fetch(`/api/datasets/${id}/query?format=csv`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(q),
    });
    if (!res.ok) throw new ApiError(res.status, 'export', 'Não foi possível exportar.');
    return res.blob();
  },

  dashboards: () => request<{ dashboards: DashboardSummary[] }>('GET', '/dashboards'),
  dashboard: (id: string) => request<{ dashboard: Dashboard }>('GET', `/dashboards/${id}`),
  createDashboard: (name: string, description = '') => request<{ dashboard: DashboardSummary }>('POST', '/dashboards', { name, description }),
  updateDashboard: (id: string, data: { name?: string; description?: string }) => request<{ dashboard: DashboardSummary }>('PATCH', `/dashboards/${id}`, data),
  deleteDashboard: (id: string) => request<void>('DELETE', `/dashboards/${id}`),
  addWidget: (dashboardId: string, w: { datasetId: string; title: string; chart: ChartKind; query: Query }) =>
    request<{ widget: Widget }>('POST', `/dashboards/${dashboardId}/widgets`, w),
  updateWidget: (dashboardId: string, widgetId: string, data: { title?: string; chart?: ChartKind }) =>
    request<void>('PATCH', `/dashboards/${dashboardId}/widgets/${widgetId}`, data),
  reorderWidgets: (dashboardId: string, ids: string[]) => request<void>('PUT', `/dashboards/${dashboardId}/widgets/order`, { ids }),
  deleteWidget: (dashboardId: string, widgetId: string) => request<void>('DELETE', `/dashboards/${dashboardId}/widgets/${widgetId}`),
};
