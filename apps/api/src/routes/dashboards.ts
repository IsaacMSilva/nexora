import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { transaction, type DB } from '../db.ts';
import { HttpError, notFound } from '../errors.ts';
import { currentUser } from '../middleware/auth.ts';
import { querySchema, runQuery, type Query } from '../analytics/query.ts';
import { getOwnedDataset } from './datasets.ts';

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

interface DashboardRow { id: string; name: string; description: string; created_at: string; updated_at: string }
interface WidgetRow { id: string; dataset_id: string; title: string; chart: string; query: string; position: number }

export function dashboardRoutes(db: DB) {
  const router = Router();

  const owned = (userId: number, id: string): DashboardRow => {
    const d = db.prepare('SELECT * FROM dashboards WHERE id = ? AND user_id = ?').get(id, userId) as DashboardRow | undefined;
    if (!d) throw notFound('Dashboard');
    return d;
  };
  const touch = (id: string) => db.prepare(`UPDATE dashboards SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(id);
  const view = (d: DashboardRow) => ({ id: d.id, name: d.name, description: d.description, createdAt: d.created_at, updatedAt: d.updated_at });

  router.get('/', (req, res) => {
    const rows = db
      .prepare(
        `SELECT d.*, (SELECT COUNT(*) FROM widgets w WHERE w.dashboard_id = d.id) AS widget_count
         FROM dashboards d WHERE d.user_id = ? ORDER BY d.updated_at DESC`,
      )
      .all(currentUser(req).id) as unknown as (DashboardRow & { widget_count: number })[];
    res.json({ dashboards: rows.map((d) => ({ ...view(d), widgetCount: Number(d.widget_count) })) });
  });

  router.post('/', (req, res) => {
    const body = dashboardSchema.parse(req.body);
    const id = randomUUID();
    db.prepare('INSERT INTO dashboards (id, user_id, name, description) VALUES (?, ?, ?, ?)').run(id, currentUser(req).id, body.name, body.description);
    res.status(201).json({ dashboard: view(owned(currentUser(req).id, id)) });
  });

  /** Dashboard com os widgets já calculados. Um widget com erro não derruba os outros. */
  router.get('/:id', (req, res) => {
    const user = currentUser(req);
    const d = owned(user.id, req.params.id);
    const widgets = db.prepare('SELECT * FROM widgets WHERE dashboard_id = ? ORDER BY position').all(d.id) as unknown as WidgetRow[];
    const datasets = new Map<string, ReturnType<typeof getOwnedDataset>>();
    const out = widgets.map((w) => {
      const query = JSON.parse(w.query) as Query;
      const base = { id: w.id, datasetId: w.dataset_id, title: w.title, chart: w.chart, query };
      try {
        if (!datasets.has(w.dataset_id)) datasets.set(w.dataset_id, getOwnedDataset(db, user.id, w.dataset_id));
        const ds = datasets.get(w.dataset_id)!;
        return { ...base, datasetName: ds.name, result: runQuery(db, ds.id, ds.columns, query) };
      } catch (err) {
        return { ...base, error: err instanceof HttpError ? err.message : 'Não foi possível calcular este widget.' };
      }
    });
    res.json({ dashboard: { ...view(d), widgets: out } });
  });

  router.patch('/:id', (req, res) => {
    const user = currentUser(req);
    owned(user.id, req.params.id);
    const body = dashboardSchema.partial().parse(req.body);
    if (body.name !== undefined) db.prepare('UPDATE dashboards SET name = ? WHERE id = ?').run(body.name, req.params.id);
    if (body.description !== undefined) db.prepare('UPDATE dashboards SET description = ? WHERE id = ?').run(body.description, req.params.id);
    touch(req.params.id);
    res.json({ dashboard: view(owned(user.id, req.params.id)) });
  });

  router.delete('/:id', (req, res) => {
    owned(currentUser(req).id, req.params.id);
    db.prepare('DELETE FROM dashboards WHERE id = ?').run(req.params.id);
    res.status(204).end();
  });

  router.post('/:id/widgets', (req, res) => {
    const user = currentUser(req);
    const d = owned(user.id, req.params.id);
    const body = widgetSchema.parse(req.body);
    const ds = getOwnedDataset(db, user.id, body.datasetId);
    runQuery(db, ds.id, ds.columns, body.query); // valida a consulta antes de salvar
    const { next } = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM widgets WHERE dashboard_id = ?').get(d.id) as { next: number };
    const id = randomUUID();
    db.prepare('INSERT INTO widgets (id, dashboard_id, dataset_id, title, chart, query, position) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      id, d.id, ds.id, body.title, body.chart, JSON.stringify(body.query), Number(next),
    );
    touch(d.id);
    res.status(201).json({ widget: { id, datasetId: ds.id, title: body.title, chart: body.chart, query: body.query } });
  });

  router.patch('/:id/widgets/:widgetId', (req, res) => {
    const d = owned(currentUser(req).id, req.params.id);
    const body = widgetPatchSchema.parse(req.body);
    const w = db.prepare('SELECT id FROM widgets WHERE id = ? AND dashboard_id = ?').get(req.params.widgetId, d.id);
    if (!w) throw notFound('Widget');
    if (body.title) db.prepare('UPDATE widgets SET title = ? WHERE id = ?').run(body.title, req.params.widgetId);
    if (body.chart) db.prepare('UPDATE widgets SET chart = ? WHERE id = ?').run(body.chart, req.params.widgetId);
    touch(d.id);
    res.status(204).end();
  });

  router.put('/:id/widgets/order', (req, res) => {
    const d = owned(currentUser(req).id, req.params.id);
    const { ids } = orderSchema.parse(req.body);
    const current = (db.prepare('SELECT id FROM widgets WHERE dashboard_id = ?').all(d.id) as { id: string }[]).map((r) => r.id);
    if (ids.length !== current.length || !ids.every((id) => current.includes(id)))
      throw new HttpError(400, 'invalid_order', 'A lista precisa conter exatamente os widgets do dashboard.');
    transaction(db, () => ids.forEach((id, i) => db.prepare('UPDATE widgets SET position = ? WHERE id = ?').run(i, id)));
    touch(d.id);
    res.status(204).end();
  });

  router.delete('/:id/widgets/:widgetId', (req, res) => {
    const d = owned(currentUser(req).id, req.params.id);
    const { changes } = db.prepare('DELETE FROM widgets WHERE id = ? AND dashboard_id = ?').run(req.params.widgetId, d.id);
    if (!changes) throw notFound('Widget');
    touch(d.id);
    res.status(204).end();
  });

  return router;
}
