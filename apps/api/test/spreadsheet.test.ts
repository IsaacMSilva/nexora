import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { parseFile } from '../src/analytics/csv.ts';
import { readSpreadsheet, serialToIso } from '../src/analytics/spreadsheet.ts';
import { fixFilename } from '../src/routes/datasets.ts';

type Cell = XLSX.CellObject | string | number | boolean | null;

/** Monta uma pasta de trabalho de verdade e grava no formato pedido, como o Excel faria. */
function workbook(sheets: Record<string, Cell[][]>, bookType: XLSX.BookType = 'xlsx'): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: 'buffer', bookType }) as Buffer;
}

const date = (serial: number, z = 'dd/mm/yyyy'): XLSX.CellObject => ({ t: 'n', v: serial, z });

// 45672 = 15/01/2025 no calendário do Excel.
const SALES: Cell[][] = [
  ['Data', 'Região', 'Receita', 'Pago'],
  [date(45672), 'Sul', 1234.5, true],
  [date(45673), 'Norte', 99, false],
  [date(45703), 'Sul', 10.25, true], // 15/02/2025
];

describe('leitura de planilhas', () => {
  it.each(['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'fods', 'xlml'] as XLSX.BookType[])('lê o formato %s com os tipos certos', (bookType) => {
    const ext = bookType === 'xlml' ? 'xml' : bookType;
    const ds = parseFile(workbook({ Vendas: SALES }, bookType), `vendas.${ext}`, 1000);
    expect(ds.sheet).toBe('Vendas');
    expect(ds.rows).toHaveLength(3);
    expect(ds.columns.map((c) => c.type)).toEqual(['date', 'string', 'number', 'boolean']);
    expect(ds.rows[0]).toEqual({ Data: '2025-01-15', Região: 'Sul', Receita: 1234.5, Pago: true });
    expect(ds.rows[2]!.Data).toBe('2025-02-15');
  });

  it('converte data com hora sem depender do fuso do servidor', () => {
    expect(serialToIso(45672)).toBe('2025-01-15');
    expect(serialToIso(45672.5625)).toBe('2025-01-15T13:30:00Z');
    const ds = parseFile(workbook({ A: [['Quando'], [date(45672.5625, 'dd/mm/yyyy hh:mm')]] }), 'a.xlsx', 10);
    expect(ds.rows[0]!.Quando).toBe('2025-01-15T13:30:00.000Z');
  });

  it('pula abas vazias e usa a primeira com dados', () => {
    const ds = parseFile(workbook({ Capa: [['Relatório']], Dados: SALES }), 'r.xlsx', 1000);
    expect(ds.sheet).toBe('Dados');
    expect(ds.rows).toHaveLength(3);
  });

  it('ignora linhas em branco, colunas vazias à direita e erros de fórmula', () => {
    const rows: Cell[][] = [
      ['Nome', 'Valor', null, null],
      [null, null, null, null],
      ['A', { t: 'e', v: 7 }, null, null], // #DIV/0!
      ['B', 3, null, null],
    ];
    const ds = parseFile(workbook({ A: rows }), 'a.xlsx', 10);
    expect(ds.columns.map((c) => c.name)).toEqual(['Nome', 'Valor']);
    expect(ds.rows).toEqual([{ Nome: 'A', Valor: null }, { Nome: 'B', Valor: 3 }]);
  });

  it('mantém texto que parece fórmula como texto', () => {
    const ds = parseFile(workbook({ A: [['Obs'], ['=1+1'], ['@SOMA']] }), 'a.xlsx', 10);
    expect(ds.columns[0]!.type).toBe('string');
    expect(ds.rows.map((r) => r.Obs)).toEqual(['=1+1', '@SOMA']);
  });

  it('respeita o limite de linhas', () => {
    const rows: Cell[][] = [['n'], ...Array.from({ length: 30 }, (_, i) => [i])];
    expect(() => readSpreadsheet(workbook({ A: rows }), 10, 100)).toThrow(/limite de 10 linhas/);
  });

  it('respeita o limite de colunas', () => {
    const header = Array.from({ length: 101 }, (_, i) => `c${i}`);
    expect(() => readSpreadsheet(workbook({ A: [header, header] }), 10, 100)).toThrow(/mais de 100 colunas/);
  });

  it('explica o erro quando o arquivo está corrompido', () => {
    expect(() => parseFile(Buffer.from('PK\u0003\u0004 lixo'), 'quebrado.xlsx', 10)).toThrow(/Não foi possível ler a planilha/);
  });

  it('continua lendo CSV pelo caminho de texto', () => {
    const ds = parseFile(Buffer.from('a;b\n1;2\n'), 'x.csv', 10);
    expect(ds.sheet).toBeUndefined();
    expect(ds.rows).toEqual([{ a: 1, b: 2 }]);
  });

  it('corrige nomes de arquivo com acento vindos do upload', () => {
    expect(fixFilename(Buffer.from('relatório.xlsx', 'utf8').toString('latin1'))).toBe('relatório.xlsx');
    expect(fixFilename('relatório.xlsx')).toBe('relatório.xlsx');
    expect(fixFilename('vendas.csv')).toBe('vendas.csv');
  });
});

describe('upload de planilhas pela API', () => {
  const config = loadConfig({ NODE_ENV: 'test', APP_ORIGINS: 'http://localhost:5173', MAX_ROWS: '1000' });
  let app: ReturnType<typeof createApp>;
  beforeEach(async () => {
    app = createApp(await openDatabase({ path: ':memory:' }), config);
  });

  it('importa um .xlsx e responde consultas sobre ele', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({ name: 'Ana', email: 'ana@example.com', password: 'senha-forte-123' });
    const res = await agent.post('/api/datasets').attach('file', workbook({ Vendas: SALES }), 'relatório de vendas.xlsx');
    expect(res.status).toBe(201);
    expect(res.body.dataset.name).toBe('relatório de vendas');
    expect(res.body.dataset.rowCount).toBe(3);

    const q = await agent.post(`/api/datasets/${res.body.dataset.id}/query`).send({
      groupBy: 'Região',
      metrics: [{ op: 'sum', column: 'Receita' }],
      sort: { by: 'm0', dir: 'desc' },
    });
    expect(q.status).toBe(200);
    expect(q.body.rows).toEqual([{ group: 'Sul', m0: 1244.75 }, { group: 'Norte', m0: 99 }]);
  });

  it('recusa extensões desconhecidas com uma mensagem que lista os formatos aceitos', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({ name: 'Ana', email: 'ana@example.com', password: 'senha-forte-123' });
    const res = await agent.post('/api/datasets').attach('file', Buffer.from('x'), 'foto.png');
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/\.xlsx/);
  });
});
