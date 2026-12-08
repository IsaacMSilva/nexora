import { parse } from 'csv-parse/sync';
import { HttpError } from '../errors.ts';
import { convert, inferType, type Cell } from './infer.ts';
import { profileColumn, type ColumnProfile } from './profile.ts';
import { isSpreadsheet, readSpreadsheet } from './spreadsheet.ts';

export interface ParsedDataset {
  columns: ColumnProfile[];
  rows: Record<string, Cell>[];
}

const MAX_COLUMNS = 100;

/** Escolhe o separador mais frequente na primeira linha (vírgula, ponto e vírgula ou tab). */
export function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const candidates = [',', ';', '\t'];
  return candidates.reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',');
}

/** Normaliza cabeçalhos: tira espaços, troca aspas duplas, preenche vazios e resolve duplicados. */
export function normalizeHeaders(raw: string[]): string[] {
  const seen = new Map<string, number>();
  return raw.map((h, i) => {
    let name = h.replace(/^﻿/, '').replace(/"/g, "'").replace(/\s+/g, ' ').trim().slice(0, 120) || `coluna_${i + 1}`;
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    if (n > 0) name = `${name}_${n + 1}`;
    return name;
  });
}

export function parseCsv(buffer: Buffer, maxRows: number): ParsedDataset {
  const text = buffer.toString('utf8');
  if (text.includes('\u0000')) {
    throw new HttpError(400, 'invalid_file', 'O arquivo não parece ser um CSV de texto. Se for uma planilha do Excel, envie com a extensão original (.xlsx, .xls…).');
  }

  let records: string[][];
  try {
    records = parse(text, {
      delimiter: detectDelimiter(text),
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: false,
      to: maxRows + 2,
    }) as string[][];
  } catch (err) {
    throw new HttpError(400, 'invalid_csv', `CSV inválido: ${(err as Error).message}`);
  }
  return buildDataset(records, maxRows, 'O CSV');
}

/** Lê o arquivo pelo tipo: planilhas do Excel/LibreOffice ou texto separado (CSV, TSV, TXT). */
export function parseFile(buffer: Buffer, filename: string, maxRows: number): ParsedDataset & { sheet?: string } {
  if (!isSpreadsheet(filename)) return parseCsv(buffer, maxRows);
  const { sheet, records } = readSpreadsheet(buffer, maxRows, MAX_COLUMNS);
  return { ...buildDataset(records, maxRows, 'A planilha'), sheet };
}

/** Primeira linha é o cabeçalho; o resto vira dados com tipo inferido por coluna. */
export function buildDataset(records: string[][], maxRows: number, what = 'O arquivo'): ParsedDataset {
  if (records.length > maxRows + 1) throw new HttpError(413, 'too_many_rows', `Limite de ${maxRows.toLocaleString('pt-BR')} linhas por arquivo.`);

  if (records.length < 2) throw new HttpError(400, 'invalid_csv', `${what} precisa de um cabeçalho e pelo menos uma linha de dados.`);
  const headers = normalizeHeaders(records[0]!);
  if (headers.length > MAX_COLUMNS) throw new HttpError(400, 'invalid_csv', `Limite de ${MAX_COLUMNS} colunas.`);

  const body = records.slice(1);
  const rawColumns = headers.map((_, ci) => body.map((r) => r[ci] ?? ''));
  const types = rawColumns.map(inferType);
  const converted = rawColumns.map((vals, ci) => vals.map((v) => convert(v, types[ci]!)));

  const columns = headers.map((h, ci) => profileColumn(h, types[ci]!, converted[ci]!));
  const rows = body.map((_, ri) => Object.fromEntries(headers.map((h, ci) => [h, converted[ci]![ri]!])));
  return { columns, rows };
}
