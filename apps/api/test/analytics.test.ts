import { describe, expect, it } from 'vitest';
import { convert, inferType, parseDate, parseNumber } from '../src/analytics/infer.ts';
import { histogram, numericStats, profileColumn, quantile } from '../src/analytics/profile.ts';
import { detectDelimiter, normalizeHeaders, parseCsv } from '../src/analytics/csv.ts';
import { buildQuery, querySchema } from '../src/analytics/query.ts';
import { csvCell } from '../src/routes/datasets.ts';

describe('inferência de tipos', () => {
  it('reconhece números no formato internacional e brasileiro', () => {
    expect(parseNumber('1234.5')).toBe(1234.5);
    expect(parseNumber('-3')).toBe(-3);
    expect(parseNumber('1.234,56')).toBe(1234.56);
    expect(parseNumber('12,5')).toBe(12.5);
    expect(parseNumber('1e3')).toBe(1000);
    expect(parseNumber('12a')).toBeUndefined();
    expect(parseNumber('')).toBeUndefined();
  });

  it('reconhece datas ISO e DD/MM/AAAA e rejeita datas impossíveis', () => {
    expect(parseDate('2024-02-29')).toBe('2024-02-29');
    expect(parseDate('31/12/2023')).toBe('2023-12-31');
    expect(parseDate('2023-02-30')).toBeUndefined();
    expect(parseDate('31/02/2023')).toBeUndefined();
    expect(parseDate('2024-05-01T10:00:00Z')).toBe('2024-05-01T10:00:00.000Z');
  });

  it('só aceita um tipo quando todos os valores preenchidos combinam', () => {
    expect(inferType(['1', '2,5', ''])).toBe('number');
    expect(inferType(['2024-01-01', '15/03/2024'])).toBe('date');
    expect(inferType(['sim', 'não', 'Sim'])).toBe('boolean');
    expect(inferType(['0', '1'])).toBe('number');
    expect(inferType(['1', 'abc'])).toBe('string');
    expect(inferType(['', ' '])).toBe('string');
  });

  it('converte células vazias em null', () => {
    expect(convert('  ', 'number')).toBeNull();
    expect(convert(' texto ', 'string')).toBe('texto');
    expect(convert('não', 'boolean')).toBe(false);
  });
});

describe('estatística', () => {
  it('calcula quantis com interpolação linear', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([5], 0.5)).toBe(5);
  });

  it('calcula média, mediana e desvio padrão amostral', () => {
    const s = numericStats([2, 4, 4, 4, 5, 5, 7, 9])!;
    expect(s.mean).toBe(5);
    expect(s.median).toBe(4.5);
    expect(s.stddev).toBeCloseTo(2.13809, 4);
    expect(s.sum).toBe(40);
    expect(s.min).toBe(2);
    expect(s.max).toBe(9);
  });

  it('distribui todos os valores no histograma', () => {
    const values = Array.from({ length: 100 }, (_, i) => i);
    const bins = histogram(values);
    expect(bins.reduce((a, b) => a + b.count, 0)).toBe(100);
    expect(bins[0]!.from).toBe(0);
    expect(bins.at(-1)!.to).toBe(99);
    expect(histogram([3, 3, 3])).toEqual([{ from: 3, to: 3, count: 3 }]);
  });

  it('usa uma faixa por valor para inteiros de amplitude pequena', () => {
    expect(histogram([1, 1, 2, 4]).map((b) => [b.from, b.count])).toEqual([[1, 2], [2, 1], [3, 0], [4, 1]]);
  });

  it('gera o perfil de colunas de texto com os valores mais frequentes', () => {
    const p = profileColumn('cidade', 'string', ['SP', 'RJ', 'SP', null]);
    expect(p).toMatchObject({ filled: 3, empty: 1, distinct: 2 });
    expect(p.top![0]).toEqual({ value: 'SP', count: 2 });
  });
});

describe('leitura de CSV', () => {
  it('detecta o separador', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a,b\n1,2')).toBe(',');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
  });

  it('normaliza cabeçalhos vazios, duplicados e com aspas', () => {
    expect(normalizeHeaders(['﻿nome', '', 'nome', 'a"b'])).toEqual(['nome', 'coluna_2', 'nome_2', "a'b"]);
  });

  it('converte as linhas com o tipo inferido de cada coluna', () => {
    const csv = 'produto;preço;data;ativo\nCafé;12,50;01/02/2024;sim\nChá;8;2024-02-03;não\n';
    const { columns, rows } = parseCsv(Buffer.from(csv), 100);
    expect(columns.map((c) => c.type)).toEqual(['string', 'number', 'date', 'boolean']);
    expect(rows[0]).toEqual({ produto: 'Café', preço: 12.5, data: '2024-02-01', ativo: true });
  });

  it('recusa arquivo sem linhas de dados ou acima do limite', () => {
    expect(() => parseCsv(Buffer.from('a,b\n'), 100)).toThrow(/pelo menos uma linha/);
    expect(() => parseCsv(Buffer.from('a\n1\n2\n3\n'), 2)).toThrow(/Limite/);
  });
});

describe('construtor de consultas', () => {
  const columns = [
    profileColumn('categoria', 'string', ['a']),
    profileColumn('valor', 'number', [1]),
    profileColumn('data', 'date', ['2024-01-01']),
  ];

  it('passa nomes de coluna como parâmetros, nunca no texto do SQL', () => {
    const evil = 'x"); DROP TABLE users; --';
    const cols = [...columns, profileColumn(evil, 'string', ['a'])];
    const q = querySchema.parse({ groupBy: evil, metrics: [{ op: 'count' }] });
    const { sql, params } = buildQuery('ds', cols, q);
    expect(sql).not.toContain('DROP');
    expect(params).toContain(`$."${evil}"`);
  });

  it('recusa colunas inexistentes e métricas incompatíveis', () => {
    expect(() => buildQuery('ds', columns, querySchema.parse({ groupBy: 'nada', metrics: [{ op: 'count' }] }))).toThrow(/inexistente/);
    expect(() => buildQuery('ds', columns, querySchema.parse({ metrics: [{ op: 'sum', column: 'categoria' }] }))).toThrow(/não se aplica/);
    expect(() => buildQuery('ds', columns, querySchema.parse({ groupBy: 'categoria', dateBucket: 'month', metrics: [{ op: 'count' }] }))).toThrow(/data/);
  });

  it('recusa operadores fora da lista', () => {
    expect(querySchema.safeParse({ metrics: [{ op: 'drop' }] }).success).toBe(false);
    expect(querySchema.safeParse({ metrics: [{ op: 'count' }], sort: { by: 'g; DROP', dir: 'asc' } }).success).toBe(false);
  });
});

describe('exportação CSV', () => {
  it('neutraliza fórmulas e escapa separadores', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(null)).toBe('');
  });
});
