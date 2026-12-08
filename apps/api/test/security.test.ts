import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase, type DB } from '../src/db.ts';
import { hashPassword, needsRehash, verifyPassword } from '../src/auth/password.ts';
import { PgStore } from '../src/middleware/rateLimit.ts';
import { assertFileContent, zipUncompressedSize } from '../src/analytics/spreadsheet.ts';

const config = loadConfig({ NODE_ENV: 'test', APP_ORIGINS: 'http://localhost:5173', MAX_ROWS: '1000' });
let db: DB;
let app: ReturnType<typeof createApp>;
let seq = 0;

// Um banco para o arquivo todo; cada teste usa e-mails próprios.
beforeAll(async () => {
  db = await openDatabase({ path: ':memory:' });
  app = createApp(db, config);
});

async function signUp() {
  const agent = request.agent(app);
  const email = `pessoa${++seq}@example.com`;
  const res = await agent.post('/api/auth/register').send({ name: 'Pessoa', email, password: 'senha-forte-123' });
  expect(res.status).toBe(201);
  return { agent, email };
}

describe('autenticação e sessões', () => {
  it('bloqueia muitas tentativas erradas na mesma conta, mesmo vindas de IPs diferentes', async () => {
    const { email } = await signUp();
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/login').set('X-Forwarded-For', `203.0.113.${i}`).send({ email, password: 'errada-errada' });
      expect(r.status).toBe(401);
    }
    const blocked = await request(app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.7').send({ email, password: 'senha-forte-123' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('rate_limited');
  });

  it('login certo não consome o limite da conta', async () => {
    const { email } = await signUp();
    for (let i = 0; i < 8; i++) {
      expect((await request(app).post('/api/auth/login').send({ email, password: 'senha-forte-123' })).status).toBe(200);
    }
  });

  it('recusa cadastro com o campo-armadilha preenchido (robôs)', async () => {
    const r = await request(app).post('/api/auth/register').send({ name: 'Bot', email: 'bot@example.com', password: 'senha-forte-123', website: 'http://spam.example' });
    expect(r.status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email: 'bot@example.com', password: 'senha-forte-123' })).status).toBe(401);
  });

  it('"sair de todos os dispositivos" derruba todas as sessões', async () => {
    const { agent, email } = await signUp();
    const other = request.agent(app);
    await other.post('/api/auth/login').send({ email, password: 'senha-forte-123' });
    expect((await other.get('/api/auth/me')).status).toBe(200);
    expect((await agent.post('/api/auth/logout-all')).status).toBe(204);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('usa o prefixo __Host- e Secure no cookie quando roda em HTTPS', async () => {
    const secureApp = createApp(db, loadConfig({ NODE_ENV: 'test', COOKIE_SECURE: 'true' }));
    const r = await request(secureApp).post('/api/auth/register').send({ name: 'Ana', email: `seg${++seq}@example.com`, password: 'senha-forte-123' });
    const cookie = r.headers['set-cookie']![0]!;
    expect(cookie).toMatch(/^__Host-nexora_session=/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it('ignora cookies de sessão inventados', async () => {
    const r = await request(app).get('/api/auth/me').set('Cookie', 'nexora_session=inventado');
    expect(r.status).toBe(401);
  });
});

describe('senhas', () => {
  it('usa scrypt com o custo mínimo da OWASP e detecta hashes antigos', async () => {
    const hash = await hashPassword('uma senha qualquer');
    expect(hash.startsWith('scrypt$131072$8$1$')).toBe(true);
    expect(await verifyPassword('uma senha qualquer', hash)).toBe(true);
    expect(await verifyPassword('outra', hash)).toBe(false);
    expect(needsRehash(hash)).toBe(false);
    expect(needsRehash('scrypt$32768$8$1$c2FsdA==$aGFzaA==')).toBe(true);
  });

  it('recusa hashes adulterados com custo absurdo', async () => {
    expect(await verifyPassword('x', 'scrypt$1099511627776$8$1$c2FsdA==$aGFzaA==')).toBe(false);
  });
});

describe('rate limit compartilhado no banco', () => {
  it('soma tentativas de "servidores" diferentes e não guarda a chave em texto', async () => {
    const a = new PgStore(db, 'teste');
    const b = new PgStore(db, 'teste');
    a.init({ windowMs: 60_000 } as never);
    b.init({ windowMs: 60_000 } as never);
    await a.increment('203.0.113.9');
    const r = await b.increment('203.0.113.9');
    expect(r.totalHits).toBe(2);
    const stored = await db.query<{ key: string }>('SELECT key FROM rate_limits');
    expect(stored.every((s) => /^[0-9a-f]{64}$/.test(s.key))).toBe(true);
  });
});

describe('cabeçalhos', () => {
  it('não deixa respostas da API em cache e desliga recursos do navegador', async () => {
    const r = await request(app).get('/api/health');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['permissions-policy']).toMatch(/camera=\(\)/);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});

describe('uploads', () => {
  const xlsx = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a'], [1]]), 'A');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  };

  it('confere o conteúdo real e não só a extensão', async () => {
    const { agent } = await signUp();
    const fake = await agent.post('/api/datasets').attach('file', Buffer.from('MZ\x90\x00 executável'), 'planilha.xlsx');
    expect(fake.status).toBe(400);
    expect(fake.body.error.message).toMatch(/não corresponde/);
    const realXlsxAsXls = await agent.post('/api/datasets').attach('file', xlsx(), 'planilha.xls');
    expect(realXlsxAsXls.status).toBe(400);
  });

  it('mede o tamanho descompactado sem descompactar e barra zip bombs', () => {
    const buf = xlsx();
    const size = zipUncompressedSize(buf)!;
    expect(size).toBeGreaterThan(0);
    // Adultera o tamanho declarado de uma entrada para simular um arquivo que "explode".
    const bomb = Buffer.from(buf);
    const cd = bomb.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bomb.writeUInt32LE(400 * 1024 * 1024, cd + 24);
    expect(() => assertFileContent(bomb, 'a.xlsx')).toThrow(/grande demais/);
  });

  it('guarda o nome do arquivo sem caminhos e recusa envios malformados com 400', async () => {
    const { agent } = await signUp();
    const r = await agent.post('/api/datasets').attach('file', Buffer.from('a,b\n1,2\n'), '..\\..\\etc\\passwd.csv');
    expect(r.status).toBe(201);
    expect(r.body.dataset.filename).not.toMatch(/[\\/]/);
    const bad = await agent.post('/api/datasets').attach('file', Buffer.from('a,b\n1,2\n'), 'x\u0007.csv');
    expect(bad.status).toBe(400);
  });
});

describe('controle de acesso', () => {
  it('ids malformados respondem 404 sem tocar no banco', async () => {
    const { agent } = await signUp();
    expect((await agent.get("/api/datasets/1' OR '1'='1")).status).toBe(404);
    expect((await agent.get('/api/dashboards/../../etc/passwd')).status).toBe(404);
  });
});
