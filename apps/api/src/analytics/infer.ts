export type ColumnType = 'number' | 'date' | 'boolean' | 'string';
export type Cell = number | string | boolean | null;

const TRUE = new Set(['true', 'sim', 'yes', 'verdadeiro', 's', 'y']);
const FALSE = new Set(['false', 'não', 'nao', 'no', 'falso', 'n']);

const NUM_STD = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i; // 1234.5, -3, 1e6
const NUM_BR = /^[+-]?\d{1,3}(\.\d{3})*,\d+$|^[+-]?\d+,\d+$/; // 1.234,56 ou 12,5
const DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const DATE_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/;

const isEmpty = (v: string) => v.trim() === '';

export function parseNumber(raw: string): number | undefined {
  const v = raw.trim();
  if (NUM_STD.test(v)) return Number(v);
  if (NUM_BR.test(v)) return Number(v.replace(/\./g, '').replace(',', '.'));
  return undefined;
}

const validYMD = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/** Converte para ISO 8601 (AAAA-MM-DD ou com hora). Aceita ISO e DD/MM/AAAA. */
export function parseDate(raw: string): string | undefined {
  const v = raw.trim();
  let m = DATE_ISO.exec(v);
  if (m) {
    if (!validYMD(+m[1]!, +m[2]!, +m[3]!)) return undefined;
    if (!m[4]) return `${m[1]}-${m[2]}-${m[3]}`;
    const d = new Date(v.replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  m = DATE_BR.exec(v);
  if (m && validYMD(+m[3]!, +m[2]!, +m[1]!)) return `${m[3]}-${m[2]}-${m[1]}`;
  return undefined;
}

export function parseBoolean(raw: string): boolean | undefined {
  const v = raw.trim().toLowerCase();
  if (TRUE.has(v)) return true;
  if (FALSE.has(v)) return false;
  return undefined;
}

/**
 * Descobre o tipo de uma coluna: o tipo é aceito só se TODOS os valores não vazios
 * puderem ser convertidos. A ordem importa: número antes de booleano, para que uma
 * coluna de 0/1 seja tratada como número.
 */
export function inferType(values: string[]): ColumnType {
  const filled = values.filter((v) => !isEmpty(v));
  if (filled.length === 0) return 'string';
  if (filled.every((v) => parseNumber(v) !== undefined)) return 'number';
  if (filled.every((v) => parseDate(v) !== undefined)) return 'date';
  if (filled.every((v) => parseBoolean(v) !== undefined)) return 'boolean';
  return 'string';
}

export function convert(raw: string, type: ColumnType): Cell {
  if (isEmpty(raw)) return null;
  switch (type) {
    case 'number': return parseNumber(raw) ?? null;
    case 'date': return parseDate(raw) ?? null;
    case 'boolean': return parseBoolean(raw) ?? null;
    default: return raw.trim();
  }
}
