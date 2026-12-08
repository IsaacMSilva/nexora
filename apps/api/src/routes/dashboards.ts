import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { DB } from '../db.ts';
import { HttpError, notFound } from '../errors.ts';
import { currentUser } from '../middleware/auth.ts';
import { querySchema, runQuery, type Query } from '../analytics/query.ts';
import { getOwnedDataset, type DatasetRecord } from './datasets.ts';

const CHARTS = ['bar', 'line', 'donut', 'table', 'kpi'] as const;

const dashboardSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome ao dashboard.').max(120),
  description: z.string().trim().max(500).default(''),
});
const widgetSchema = z.object({
  datasetId: z.string().uuid(),
  title: z.string().trim().min(1).max(120),
  chart: z.enum(CHARTS),
  query: querySchema,
});
const widgetPatchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  chart: z.enum(CHARTS).optional(),
});
const orderSchema = z.object({ ids: z.array(z.string().uuid()).max(100) });

interface DashboardRow { id: string; name: string; description: string; created_at: Date | string; updated_at: Date | string }
interface WidgetRow { id: string; dataset_id: string; title: string; chart: string; query: Query | string; position: number }

const iso = (d: Date | string) => new Date(d).toISOString();
const isUuid = (s: string) => z.string().uuid().safeParse(s).success;

export function dashboardRoutes(db: DB) {
  const router = Router();

  const owned = async (userId: number, id: string): Promise<DashboardRow> => {
    const d = isUuid(id) ? await db.one<DashboardRow>('SELECT * FROM dashboards WHERE id = $1 AND user_id = $2', [id, userId]) : undefined;
    if (!d) throw notFound('Dashboard');
    return d;
  };
  const touch = (id: string) => db.query('UPDATE dashboards SET updated_at = now() WHERE id = $1', [id]);
  const view = (d: DashboardRow) => ({ id: d.id, name: d.name, description: d.description, createdAt: iso(d.created_at), updatedAt: iso(d.updated_at) });
  const widgetIn = async (dashboardId: string, widgetId: string) =>
    isUuid(widgetId) ? db.one('SELECT id FROM widgets WHERE id = $1 AND dashboard_id = $2', [widgetId, dashboardId]) : undefined;

  router.get('/', async (req, res) => {
    const rows = await db.query<DashboardRow & { widget_count: number }>(
      `SELECT d.*, (SELECT COUNT(*)::int FROM widgets w WHERE w.dashboard_id = d.id) AS widget_count
       FROM dashboards d WHERE d.user_id = $1 ORDER BY d.updated_at DESC`,
      [currentUser(req).id],
    );
    res.json({ dashboards: rows.map((d) => ({ ...view(d), widgetCount: Number(d.widget_count) })) });
  });

  router.post('/', async (req, res) => {
    const body = dashboardSchema.parse(req.body);
    const user = currentUser(req);
    const count = await db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM dashboards WHERE user_id = $1', [user.id]);
    if (Number(count?.n) >= 200) throw new HttpError(400, 'limit_reached', 'Limite de 200 dashboards por conta.');
    const id = randomUUID();
    await db.query('INSERT INTO dashboards (id, user_id, name, description) VALUES ($1, $2, $3, $4)', [id, user.id, body.name, body.description]);
    res.status(201).json({ dashboard: view(await owned(user.id, id)) });
  });

  /** Dashboard com os widgets já calculados. Um widget com erro não derruba os outros. */
  router.get('/:id', async (req, res) => {
    const user = currentUser(req);
    const d = await owned(user.id, req.params.id);
    const widgets = await db.query<WidgetRow>('SELECT * FROM widgets WHERE dashboard_id = $1 ORDER BY position', [d.id]);
    const datasets = new Map<string, Promise<DatasetRecord>>();
    const out = await Promise.all(
      widgets.map(async (w) => {
        const query = (typeof w.query === 'string' ? JSON.parse(w.query) : w.query) as Query;
        const base = { id: w.id, datasetId: w.dataset_id, title: w.title, chart: w.chart, query };
        try {
          if (!datasets.has(w.dataset_id)) datasets.set(w.dataset_id, getOwnedDataset(db, user.id, w.dataset_id));
          const ds = await datasets.get(w.dataset_id)!;
          return { ...base, datasetName: ds.name, result: await runQuery(db, ds.id, ds.columns, query) };
        } catch (err) {
          return { ...base, error: err instanceof HttpError ? err.message : 'Não foi possível calcular este widget.' };
        }
      }),
    );
    res.json({ dashboard: { ...view(d), widgets: out } });
  });

  router.patch('/:id', async (req, res) => {
    const user = currentUser(req);
    await owned(user.id, req.params.id);
    const body = dashboardSchema.partial().parse(req.body);
    if (body.name !== undefined) await db.query('UPDATE dashboards SET name = $1 WHERE id = $2', [body.name, req.params.id]);
    if (body.description !== undefined) await db.query('UPDATE dashboards SET description = $1 WHERE id = $2', [body.description, req.params.id]);
    await touch(req.params.id);
    res.json({ dashboard: view(await owned(user.id, req.params.id)) });
  });

  router.delete('/:id', async (req, res) => {
    const user = currentUser(req);
    await owned(user.id, req.params.id);
    await db.query('DELETE FROM dashboards WHERE id = $1 AND user_id = $2', [req.params.id, user.id]);
    res.status(204).end();
  });

  router.post('/:id/widgets', async (req, res) => {
    const user = currentUser(req);
    const d = await owned(user.id, req.params.id);
    const body = widgetSchema.parse(req.body);
    const ds = await getOwnedDataset(db, user.id, body.datasetId);
    await runQuery(db, ds.id, ds.columns, body.query); // valida a consulta antes de salvar
    const id = randomUUID();
    await db.transaction(async (tx) => {
      const row = await tx.one<{ n: number; next: number }>(
        'SELECT COUNT(*)::int AS n, COALESCE(MAX(position), -1) + 1 AS next FROM widgets WHERE dashboard_id = $1',
        [d.id],
      );
      if (Number(row?.n) >= 100) throw new HttpError(400, 'limit_reached', 'Limite de 100 gráficos por dashboard.');
      await tx.query('INSERT INTO widgets (id, dashboard_id, dataset_id, title, chart, query, position) VALUES ($1, $2, $3, $4, $5, $6, $7)', [
        id, d.id, ds.id, body.title, body.chart, JSON.stringify(body.query), Number(row?.next ?? 0),
      ]);
    });
    await touch(d.id);
    res.status(201).json({ widget: { id, datasetId: ds.id, title: body.title, chart: body.chart, query: body.query } });
  });

  router.patch('/:id/widgets/:widgetId', async (req, res) => {
    const d = await owned(currentUser(req).id, req.params.id);
    const body = widgetPatchSchema.parse(req.body);
    if (!(await widgetIn(d.id, req.params.widgetId))) throw notFound('Widget');
    if (body.title) await db.query('UPDATE widgets SET title = $1 WHERE id = $2', [body.title, req.params.widgetId]);
    if (body.chart) await db.query('UPDATE widgets SET chart = $1 WHERE id = $2', [body.chart, req.params.widgetId]);
    await touch(d.id);
    res.status(204).end();
  });

  router.put('/:id/widgets/order', async (req, res) => {
    const d = await owned(currentUser(req).id, req.params.id);
    const { ids } = orderSchema.parse(req.body);
    const current = (await db.query<{ id: string }>('SELECT id FROM widgets WHERE dashboard_id = $1', [d.id])).map((r) => r.id);
    if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((id) => current.includes(id)))
      throw new HttpError(400, 'invalid_order', 'A lista precisa conter exatamente os widgets do dashboard.');
    await db.transaction(async (tx) => {
      for (const [i, id] of ids.entries()) await tx.query('UPDATE widgets SET position = $1 WHERE id = $2 AND dashboard_id = $3', [i, id, d.id]);
    });
    await touch(d.id);
    res.status(204).end();
  });

  router.delete('/:id/widgets/:widgetId', async (req, res) => {
    const d = await owned(currentUser(req).id, req.params.id);
    if (!(await widgetIn(d.id, req.params.widgetId))) throw notFound('Widget');
    await db.query('DELETE FROM widgets WHERE id = $1 AND dashboard_id = $2', [req.params.widgetId, d.id]);
    await touch(d.id);
    res.status(204).end();
  });

  return router;
}
