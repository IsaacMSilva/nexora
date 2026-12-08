import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';

const config = loadConfig({ NODE_ENV: 'test', APP_ORIGINS: 'http://localhost:5173', MAX_ROWS: '1000' });

const SALES = [
  'data,regiao,produto,quantidade,receita',
  '2024-01-05,Sul,Café,3,45.00',
  '2024-01-20,Norte,Chá,1,12.50',
  '2024-02-02,Sul,Chá,2,25.00',
  '2024-02-14,Sudeste,Café,5,75.00',
  '2024-02-28,Sul,Café,,',
].join('\n');

let app: ReturnType<typeof createApp>;
beforeEach(async () => {
  app = createApp(await openDatabase({ path: ':memory:' }), config);
});

async function signUp(email = 'ana@example.com') {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ name: 'Ana', email, password: 'senha-forte-123' });
  expect(res.status).toBe(201);
  return agent;
}

async function upload(agent: ReturnType<typeof request.agent>, csv = SALES, filename = 'vendas.csv') {
  return agent.post('/api/datasets').attach('file', Buffer.from(csv), filename);
}

describe('autenticação', () => {
  it('cadastra, mantém a sessão por cookie httpOnly e faz logout', async () => {
    const agent = request.agent(app);
    const reg = await agent.post('/api/auth/register').send({ name: 'Ana', email: 'ANA@example.com', password: 'senha-forte-123' });
    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe('ana@example.com');
    const cookie = reg.headers['set-cookie']![0]!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);

    expect((await agent.get('/api/auth/me')).body.user.name).toBe('Ana');
    expect((await agent.post('/api/auth/logout')).status).toBe(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('valida os dados do cadastro', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'A', email: 'x', password: '123' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation_error');
    expect(res.body.error.issues.map((i: { path: string }) => i.path).sort()).toEqual(['email', 'name', 'password']);
  });

  it('não permite e-mail duplicado e não diferencia maiúsculas', async () => {
    await signUp('bia@example.com');
    const res = await request(app).post('/api/auth/register').send({ name: 'Bia', email: 'Bia@Example.com', password: 'senha-forte-123' });
    expect(res.status).toBe(409);
  });

  it('login com senha errada ou e-mail inexistente dá a mesma resposta', async () => {
    await signUp();
    const wrong = await request(app).post('/api/auth/login').send({ email: 'ana@example.com', password: 'errada-errada' });
    const missing = await request(app).post('/api/auth/login').send({ email: 'ninguem@example.com', password: 'errada-errada' });
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.body).toEqual(missing.body);
    const ok = await request(app).post('/api/auth/login').send({ email: 'ana@example.com', password: 'senha-forte-123' });
    expect(ok.status).toBe(200);
  });

  it('bloqueia requisições de escrita vindas de outra origem (CSRF)', async () => {
    const res = await request(app).post('/api/auth/login').set('Origin', 'https://site-malicioso.example').send({ email: 'a@b.co', password: 'x' });
    expect(res.status).toBe(403);
    const allowed = await request(app).post('/api/auth/login').set('Origin', 'http://localhost:5173').send({ email: 'a@b.co', password: 'x' });
    expect(allowed.status).toBe(401);
  });

  it('exige login nas rotas de dados', async () => {
    expect((await request(app).get('/api/datasets')).status).toBe(401);
    expect((await request(app).get('/api/dashboards')).status).toBe(401);
  });
});

describe('datasets', () => {
  it('importa um CSV, infere os tipos e gera o perfil das colunas', async () => {
    const agent = await signUp();
    const res = await upload(agent);
    expect(res.status).toBe(201);
    const ds = res.body.dataset;
    expect(ds.rowCount).toBe(5);
    expect(ds.name).toBe('vendas');
    const byName = Object.fromEntries(ds.columns.map((c: { name: string }) => [c.name, c]));
    expect(byName.data.type).toBe('date');
    expect(byName.regiao.type).toBe('string');
    expect(byName.receita.type).toBe('number');
    expect(byName.receita.empty).toBe(1);
    expect(byName.receita.numeric.sum).toBe(157.5);
    expect(byName.regiao.top[0]).toEqual({ value: 'Sul', count: 3 });

    const list = await agent.get('/api/datasets');
    expect(list.body.datasets).toHaveLength(1);
    expect(list.body.datasets[0].columnCount).toBe(5);
  });

  it('pagina as linhas', async () => {
    const agent = await signUp();
    const { body } = await upload(agent);
    const page = await agent.get(`/api/datasets/${body.dataset.id}/rows?offset=3&limit=10`);
    expect(page.body.total).toBe(5);
    expect(page.body.rows).toHaveLength(2);
    expect(page.body.rows[1].receita).toBeNull();
  });

  it('recusa arquivos que não são CSV', async () => {
    const agent = await signUp();
    expect((await upload(agent, 'x', 'foto.png')).status).toBe(400);
    expect((await upload(agent, 'so,cabecalho\n')).status).toBe(400);
    expect((await agent.post('/api/datasets')).status).toBe(400);
  });

  it('isola os dados entre usuários', async () => {
    const ana = await signUp('ana@example.com');
    const { body } = await upload(ana);
    const beto = await signUp('beto@example.com');
    const id = body.dataset.id;
    expect((await beto.get(`/api/datasets/${id}`)).status).toBe(404);
    expect((await beto.get(`/api/datasets/${id}/rows`)).status).toBe(404);
    expect((await beto.post(`/api/datasets/${id}/query`).send({ metrics: [{ op: 'count' }] })).status).toBe(404);
    expect((await beto.delete(`/api/datasets/${id}`)).status).toBe(404);
    expect((await ana.get(`/api/datasets/${id}`)).status).toBe(200);
  });

  it('renomeia e exclui', async () => {
    const agent = await signUp();
    const { body } = await upload(agent);
    const id = body.dataset.id;
    expect((await agent.patch(`/api/datasets/${id}`).send({ name: 'Vendas 2024' })).body.dataset.name).toBe('Vendas 2024');
    expect((await agent.delete(`/api/datasets/${id}`)).status).toBe(204);
    expect((await agent.get(`/api/datasets/${id}`)).status).toBe(404);
  });
});

describe('consultas', () => {
  async function setup() {
    const agent = await signUp();
    const { body } = await upload(agent);
    return { agent, id: body.dataset.id as string };
  }

  it('agrupa e agrega', async () => {
    const { agent, id } = await setup();
    const res = await agent.post(`/api/datasets/${id}/query`).send({
      groupBy: 'regiao',
      metrics: [{ op: 'sum', column: 'receita' }, { op: 'count' }],
      sort: { by: 'm0', dir: 'desc' },
    });
    expect(res.status).toBe(200);
    expect(res.body.columns.map((c: { label: string }) => c.label)).toEqual(['regiao', 'Soma de receita', 'Contagem de linhas']);
    expect(res.body.rows).toEqual([
      { group: 'Sudeste', m0: 75, m1: 1 },
      { group: 'Sul', m0: 70, m1: 3 },
      { group: 'Norte', m0: 12.5, m1: 1 },
    ]);
  });

  it('agrupa datas por mês', async () => {
    const { agent, id } = await setup();
    const res = await agent.post(`/api/datasets/${id}/query`).send({ groupBy: 'data', dateBucket: 'month', metrics: [{ op: 'count' }] });
    expect(res.body.rows).toEqual([
      { group: '2024-01', m0: 2 },
      { group: '2024-02', m0: 3 },
    ]);
  });

  it('aplica filtros', async () => {
    const { agent, id } = await setup();
    const q = (filters: object[]) => agent.post(`/api/datasets/${id}/query`).send({ metrics: [{ op: 'count' }], filters });
    expect((await q([{ column: 'produto', op: 'eq', value: 'Café' }])).body.rows[0].m0).toBe(3);
    expect((await q([{ column: 'receita', op: 'gt', value: 20 }])).body.rows[0].m0).toBe(3);
    expect((await q([{ column: 'receita', op: 'empty' }])).body.rows[0].m0).toBe(1);
    expect((await q([{ column: 'regiao', op: 'contains', value: 'su' }])).body.rows[0].m0).toBe(4);
    expect((await q([{ column: 'data', op: 'gte', value: '2024-02-01' }])).body.rows[0].m0).toBe(3);
  });

  it('exporta em CSV', async () => {
    const { agent, id } = await setup();
    const res = await agent.post(`/api/datasets/${id}/query?format=csv`).send({ groupBy: 'produto', metrics: [{ op: 'count' }] });
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text).toContain('produto,Contagem de linhas');
    expect(res.text).toContain('Café,3');
  });

  it('devolve 400 para consultas inválidas', async () => {
    const { agent, id } = await setup();
    const res = await agent.post(`/api/datasets/${id}/query`).send({ groupBy: 'inexistente', metrics: [{ op: 'count' }] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_query');
  });
});

describe('dashboards', () => {
  it('cria dashboard com widgets calculados, reordena e remove', async () => {
    const agent = await signUp();
    const { body } = await upload(agent);
    const datasetId = body.dataset.id;

    const d = await agent.post('/api/dashboards').send({ name: 'Vendas', description: 'Visão geral' });
    expect(d.status).toBe(201);
    const id = d.body.dashboard.id;

    const w1 = await agent.post(`/api/dashboards/${id}/widgets`).send({
      datasetId, title: 'Receita por região', chart: 'bar', query: { groupBy: 'regiao', metrics: [{ op: 'sum', column: 'receita' }] },
    });
    const w2 = await agent.post(`/api/dashboards/${id}/widgets`).send({
      datasetId, title: 'Total de pedidos', chart: 'kpi', query: { metrics: [{ op: 'count' }] },
    });
    expect(w1.status).toBe(201);
    expect(w2.status).toBe(201);

    const full = await agent.get(`/api/dashboards/${id}`);
    expect(full.body.dashboard.widgets.map((w: { title: string }) => w.title)).toEqual(['Receita por região', 'Total de pedidos']);
    expect(full.body.dashboard.widgets[1].result.rows[0].m0).toBe(5);

    await agent.put(`/api/dashboards/${id}/widgets/order`).send({ ids: [w2.body.widget.id, w1.body.widget.id] }).expect(204);
    const reordered = await agent.get(`/api/dashboards/${id}`);
    expect(reordered.body.dashboard.widgets[0].title).toBe('Total de pedidos');

    await agent.delete(`/api/dashboards/${id}/widgets/${w1.body.widget.id}`).expect(204);
    expect((await agent.get('/api/dashboards')).body.dashboards[0].widgetCount).toBe(1);
  });

  it('não aceita widget com consulta inválida nem dataset de outro usuário', async () => {
    const ana = await signUp('ana@example.com');
    const { body } = await upload(ana);
    const beto = await signUp('beto@example.com');
    const d = await beto.post('/api/dashboards').send({ name: 'Meu' });
    const res = await beto.post(`/api/dashboards/${d.body.dashboard.id}/widgets`).send({
      datasetId: body.dataset.id, title: 'x', chart: 'bar', query: { metrics: [{ op: 'count' }] },
    });
    expect(res.status).toBe(404);

    const own = await ana.post('/api/dashboards').send({ name: 'D' });
    const bad = await ana.post(`/api/dashboards/${own.body.dashboard.id}/widgets`).send({
      datasetId: body.dataset.id, title: 'x', chart: 'bar', query: { metrics: [{ op: 'avg', column: 'regiao' }] },
    });
    expect(bad.status).toBe(400);
  });

  it('remove os widgets quando o dataset é excluído', async () => {
    const agent = await signUp();
    const { body } = await upload(agent);
    const d = await agent.post('/api/dashboards').send({ name: 'D' });
    await agent.post(`/api/dashboards/${d.body.dashboard.id}/widgets`).send({
      datasetId: body.dataset.id, title: 'x', chart: 'kpi', query: { metrics: [{ op: 'count' }] },
    });
    await agent.delete(`/api/datasets/${body.dataset.id}`).expect(204);
    expect((await agent.get(`/api/dashboards/${d.body.dashboard.id}`)).body.dashboard.widgets).toHaveLength(0);
  });
});

describe('infraestrutura', () => {
  it('health check e cabeçalhos de segurança', async () => {
    const res = await request(app).get('/api/health');
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('responde 404 em JSON para rotas desconhecidas e 400 para JSON malformado', async () => {
    expect((await request(app).get('/api/nada')).body.error.code).toBe('not_found');
    const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(bad.status).toBe(400);
  });
});
