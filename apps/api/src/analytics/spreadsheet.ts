import * as XLSX from 'xlsx';
import { HttpError } from '../errors.ts';

/** Formatos lidos pelo SheetJS: Excel (novo, antigo, binário, com macros, modelos, XML 2003) e OpenDocument. */
export const SPREADSHEET_EXTENSIONS = ['xlsx', 'xlsm', 'xlsb', 'xls', 'xltx', 'xltm', 'xlt', 'xml', 'ods', 'fods'] as const;
export const isSpreadsheet = (filename: string) =>
  SPREADSHEET_EXTENSIONS.some((ext) => filename.toLowerCase().endsWith(`.${ext}`));

const ZIP_FORMATS = ['xlsx', 'xlsm', 'xlsb', 'xltx', 'xltm', 'ods'];
const CFB_FORMATS = ['xls', 'xlt'];
const XML_FORMATS = ['xml', 'fods'];
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const CFB_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
// Limite do conteúdo descompactado de um .xlsx/.ods: barra "zip bombs" (arquivos pequenos que explodem na memória).
export const MAX_UNZIPPED_BYTES = 300 * 1024 * 1024;

const looksLikeXml = (buf: Buffer) => /^﻿?\s*</.test(buf.subarray(0, 512).toString('utf8'));

/** Soma o tamanho descompactado declarado no diretório central do ZIP, sem descompactar nada. */
export function zipUncompressedSize(buf: Buffer): number | undefined {
  // Registro "fim do diretório central" (assinatura 0x06054b50) fica nos últimos 64 KB + 22 bytes.
  const min = Math.max(0, buf.length - 65_557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return undefined;
  const entries = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || offset === 0xffffffff) return undefined; // ZIP64: não usado por planilhas comuns
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) return undefined;
    const size = buf.readUInt32LE(offset + 24);
    if (size === 0xffffffff) return undefined;
    total += size;
    offset += 46 + buf.readUInt16LE(offset + 28) + buf.readUInt16LE(offset + 30) + buf.readUInt16LE(offset + 32);
  }
  return total;
}

/**
 * Confere o conteúdo real do arquivo, não só a extensão: um .xlsx precisa ser um ZIP,
 * um .xls um arquivo do Office (ou HTML/XML, que o Excel também salva com essa extensão).
 */
export function assertFileContent(buf: Buffer, filename: string) {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const wrong = () => {
    throw new HttpError(400, 'invalid_file', `O conteúdo não corresponde a um arquivo .${ext}. Abra no Excel e salve de novo.`);
  };
  if (ZIP_FORMATS.includes(ext)) {
    if (!buf.subarray(0, 4).equals(ZIP_MAGIC)) wrong();
    const size = zipUncompressedSize(buf);
    if (size === undefined) wrong();
    if (size! > MAX_UNZIPPED_BYTES) throw new HttpError(413, 'file_too_large', 'A planilha descompactada é grande demais para ser analisada.');
  } else if (CFB_FORMATS.includes(ext)) {
    if (!buf.subarray(0, 8).equals(CFB_MAGIC) && !looksLikeXml(buf)) wrong();
  } else if (XML_FORMATS.includes(ext)) {
    if (!looksLikeXml(buf)) wrong();
  }
  // CSV/TSV/TXT: o leitor de texto já recusa arquivos binários.
}

export interface SheetRecords {
  sheet: string;
  records: string[][];
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/**
 * Converte um número de série do Excel (dias desde 1900) em data ISO, sem depender do fuso
 * do servidor. Datas puras viram AAAA-MM-DD; com horário, AAAA-MM-DDTHH:MM:SSZ.
 */
export function serialToIso(serial: number): string | undefined {
  const p = XLSX.SSF.parse_date_code(serial);
  if (!p || !p.y) return undefined;
  const date = `${pad(p.y, 4)}-${pad(p.m)}-${pad(p.d)}`;
  return p.H || p.M || p.S ? `${date}T${pad(p.H)}:${pad(p.M)}:${pad(p.S)}Z` : date;
}

/**
 * Transforma cada célula em texto, no mesmo formato que viria de um CSV. Assim a inferência
 * de tipos e o perfil das colunas funcionam igual para os dois tipos de arquivo.
 */
function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  switch (cell.t) {
    case 'b':
      return cell.v ? 'true' : 'false';
    case 'n': {
      const v = cell.v as number;
      if (cell.z && XLSX.SSF.is_date(cell.z)) return serialToIso(v) ?? String(v);
      return Number.isFinite(v) ? String(v) : '';
    }
    case 'd': {
      const d = cell.v as Date;
      if (Number.isNaN(d.getTime())) return '';
      const iso = d.toISOString();
      return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.replace(/\.\d{3}Z$/, 'Z');
    }
    case 'e': // #DIV/0!, #N/D…: tratado como célula vazia
    case 'z':
      return '';
    default:
      return String(cell.v);
  }
}

const isBlank = (row: string[]) => row.every((v) => v.trim() === '');

/**
 * Lê planilhas do Excel e do LibreOffice. Usa a primeira aba que tiver cabeçalho e dados.
 * Fórmulas não são executadas: vale o último resultado salvo no arquivo.
 */
export function readSpreadsheet(buffer: Buffer, maxRows: number, maxColumns: number): SheetRecords {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'buffer',
      dense: true,
      cellNF: true, // precisamos do formato para saber se um número é data
      cellDates: false,
      cellFormula: false,
      cellHTML: false,
      cellText: false,
      UTC: true,
      sheetRows: maxRows + 2,
    });
  } catch (err) {
    const msg = (err as Error).message ?? '';
    // O Excel grava arquivos com senha num contêiner criptografado; o SheetJS avisa com "password-protected".
    if (/password/i.test(msg)) {
      throw new HttpError(400, 'protected_file', 'A planilha está protegida por senha. Remova a senha no Excel e envie de novo.');
    }
    throw new HttpError(400, 'invalid_spreadsheet', 'Não foi possível ler a planilha. Confira se o arquivo abre no Excel e não está corrompido.');
  }

  let fallback: SheetRecords | undefined;
  for (const name of workbook.SheetNames) {
    const ws = workbook.Sheets[name];
    if (!ws) continue;

    // Com sheetRows, o SheetJS guarda em !fullref o tamanho real da aba.
    const full = ws['!fullref'] ? XLSX.utils.decode_range(ws['!fullref']) : undefined;
    if (full && full.e.r - full.s.r > maxRows) {
      throw new HttpError(413, 'too_many_rows', `A aba "${name}" passa do limite de ${maxRows.toLocaleString('pt-BR')} linhas.`);
    }

    const data = (ws['!data'] ?? []) as (XLSX.CellObject[] | undefined)[];
    const range = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : undefined;
    if (!range) continue;
    const records: string[][] = [];
    let width = 0; // última coluna com algum valor (ignora células só formatadas à direita)
    for (let r = range.s.r; r <= range.e.r; r++) {
      const src = data[r] ?? [];
      const row: string[] = [];
      for (let c = range.s.c; c < src.length; c++) row.push(cellText(src[c]));
      if (isBlank(row)) continue;
      for (let c = row.length - 1; c >= width; c--) if (row[c]!.trim() !== '') { width = c + 1; break; }
      if (width > maxColumns) {
        throw new HttpError(400, 'invalid_spreadsheet', `A aba "${name}" tem mais de ${maxColumns} colunas.`);
      }
      records.push(row);
    }
    const trimmed = records.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? ''));

    const result = { sheet: name, records: trimmed };
    if (trimmed.length >= 2) return result;
    fallback ??= result;
  }
  return fallback ?? { sheet: workbook.SheetNames[0] ?? '', records: [] };
}
