const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

export const num = (n: number | null | undefined) => (n === null || n === undefined ? '—' : nf.format(n));
export const short = (n: number) => (Math.abs(n) >= 10_000 ? compact.format(n) : nf.format(n));
export const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

export function date(iso: string) {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function relative(iso: string) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  return date(iso);
}

export const cell = (v: unknown) =>
  v === null || v === undefined ? '' : typeof v === 'number' ? nf.format(v) : typeof v === 'boolean' ? (v ? 'sim' : 'não') : String(v);

export const TYPE_LABEL = { number: 'número', date: 'data', boolean: 'sim/não', string: 'texto' } as const;
