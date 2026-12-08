import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { ChartKind, ColumnProfile, DashboardSummary, Dataset, Query, QueryResult } from '../types';
import { cell, date, num, plural, TYPE_LABEL } from '../format';
import { navigate } from '../router';
import { Histogram, ResultChart, TopValues } from '../components/Charts';
import { QueryBuilder, defaultQuery, readyQuery } from '../components/QueryBuilder';
import { Dialog, ErrorNote, Icon, PageSkeleton, Spinner, useToast } from '../components/ui';

interface Props {
  id: string;
  dashboards: DashboardSummary[];
  refresh: () => Promise<void>;
}

export function DatasetPage({ id, dashboards, refresh }: Props) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setDataset(null);
    setError(null);
    api.dataset(id).then((r) => setDataset(r.dataset), setError);
  }, [id]);

  if (error) return <div className="page"><ErrorNote error={error} /></div>;
  if (!dataset) return <PageSkeleton />;
  return <DatasetView key={dataset.id} dataset={dataset} setDataset={setDataset} dashboards={dashboards} refresh={refresh} />;
}

function DatasetView({ dataset, setDataset, dashboards, refresh }: { dataset: Dataset; setDataset: (d: Dataset) => void } & Omit<Props, 'id'>) {
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const types = useMemo(() => {
    const t = { number: 0, date: 0, boolean: 0, string: 0 };
    dataset.columns.forEach((c) => t[c.type]++);
    return t;
  }, [dataset]);

  async function rename(name: string) {
    const clean = name.trim();
    if (!clean || clean === dataset.name) return;
    const { dataset: updated } = await api.renameDataset(dataset.id, clean);
    setDataset(updated);
    await refresh();
  }

  async function remove() {
    await api.deleteDataset(dataset.id);
    await refresh();
    toast(`"${dataset.name}" excluído.`);
    navigate('/');
  }

  const facts = [
    plural(dataset.rowCount, 'linha', 'linhas'),
    plural(dataset.columns.length, 'coluna', 'colunas'),
    `importado de ${dataset.filename} em ${date(dataset.createdAt)}`,
  ];

  return (
    <div className="page" data-page-ready>
      <header className="page-head">
        <div>
          <h1 className="page-title">
            <input className="title-input" defaultValue={dataset.name} aria-label="Nome do dataset" maxLength={120}
              onBlur={(e) => rename(e.target.value).catch((err) => toast(err.message, 'error'))}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </h1>
          <p className="page-sub">{facts.join(', ')}.</p>
        </div>
        <button className="btn btn-danger-quiet" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={16} /> Excluir</button>
      </header>

      <section aria-labelledby="cols-title">
        <div className="section-head">
          <h2 id="cols-title" className="section-title">Colunas</h2>
          <p className="muted">
            {(Object.keys(types) as (keyof typeof types)[]).filter((k) => types[k]).map((k) => `${types[k]} de ${TYPE_LABEL[k]}`).join(', ')}
          </p>
        </div>
        <div className="columns" data-tour="columns">
          {dataset.columns.map((c, i) => <ColumnTile key={c.name} column={c} total={dataset.rowCount} index={i} />)}
        </div>
      </section>

      <Explorer dataset={dataset} dashboards={dashboards} refresh={refresh} />
      <Preview dataset={dataset} />

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Excluir dataset?">
        <p>
          "{dataset.name}" e as {num(dataset.rowCount)} linhas serão apagados. Gráficos de dashboards que usam este dataset também serão removidos.
          Não dá para desfazer.
        </p>
        <div className="dialog-actions">
          <button className="btn" onClick={() => setConfirmDelete(false)}>Cancelar</button>
          <button className="btn btn-danger" onClick={() => remove().catch((err) => toast(err.message, 'error'))}>Excluir dataset</button>
        </div>
      </Dialog>
    </div>
  );
}

function ColumnTile({ column: c, total, index }: { column: ColumnProfile; total: number; index: number }) {
  const fill = total ? Math.round((c.filled / total) * 100) : 0;
  return (
    <article className={`col col-${c.type}`} style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}>
      <header>
        <h3 title={c.name}>{c.name}</h3>
        <span className="type-tag">{TYPE_LABEL[c.type]}</span>
      </header>
      {c.numeric && <Histogram profile={c} />}
      {c.top && <TopValues profile={c} />}
      {c.dateRange && (
        <div className="date-range" aria-label={`De ${date(c.dateRange.min)} a ${date(c.dateRange.max)}`}>
          <i aria-hidden="true" />
          <div><span>{date(c.dateRange.min)}</span><span>{date(c.dateRange.max)}</span></div>
        </div>
      )}
      <dl className="col-stats">
        {c.numeric && (
          <>
            <div><dt>média</dt><dd>{num(c.numeric.mean)}</dd></div>
            <div><dt>mediana</dt><dd className="amber">{num(c.numeric.median)}</dd></div>
            <div><dt>desvio</dt><dd>{num(c.numeric.stddev)}</dd></div>
          </>
        )}
        <div><dt>distintos</dt><dd>{num(c.distinct)}</dd></div>
        <div>
          <dt>preenchido</dt>
          <dd className={fill < 100 ? 'warn' : undefined} title={`${num(c.empty)} vazios`}>{fill}%</dd>
        </div>
      </dl>
    </article>
  );
}

const CHARTS: { kind: ChartKind; label: string }[] = [
  { kind: 'bar', label: 'Barras' },
  { kind: 'line', label: 'Linha' },
  { kind: 'donut', label: 'Rosca' },
  { kind: 'table', label: 'Tabela' },
  { kind: 'kpi', label: 'Número' },
];

function Explorer({ dataset, dashboards, refresh }: { dataset: Dataset; dashboards: DashboardSummary[]; refresh: () => Promise<void> }) {
  const toast = useToast();
  const [query, setQuery] = useState<Query>(() => defaultQuery(dataset.columns));
  const [chart, setChart] = useState<ChartKind>(() => (dataset.columns.find((c) => c.name === query.groupBy)?.type === 'date' ? 'line' : 'bar'));
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const ready = useMemo(() => readyQuery(query), [query]);
  const key = JSON.stringify(ready);

  // Recalcula 250 ms depois da última mudança, e ignora respostas atrasadas.
  useEffect(() => {
    let live = true;
    setLoading(true);
    const t = setTimeout(() => {
      api.query(dataset.id, ready)
        .then((r) => { if (live) { setResult(r); setError(null); } })
        .catch((e) => live && setError(e))
        .finally(() => live && setLoading(false));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [dataset.id, key]);

  // Ao trocar o agrupamento, sugere o gráfico que combina: linha para datas, barras para categorias.
  function changeQuery(next: Query) {
    if (next.groupBy !== query.groupBy) {
      const isDate = dataset.columns.find((c) => c.name === next.groupBy)?.type === 'date';
      if (!next.groupBy) setChart('kpi');
      else if (isDate && (chart === 'bar' || chart === 'kpi')) setChart('line');
      else if (!isDate && (chart === 'line' || chart === 'kpi')) setChart('bar');
    }
    setQuery(next);
  }

  async function download() {
    try {
      const blob = await api.exportCsv(dataset.id, ready);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${dataset.name}-consulta.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  const metricLabel = result?.columns.find((c) => c.key === 'm0')?.label ?? '';
  const bucket = { day: 'dia', month: 'mês', year: 'ano' } as const;
  const suggestedTitle = query.groupBy ? `${metricLabel} por ${query.dateBucket ? bucket[query.dateBucket] : query.groupBy}` : metricLabel;

  return (
    <section className="explorer" aria-labelledby="exp-title">
      <div className="section-head">
        <h2 id="exp-title" className="section-title">Explorar</h2>
        <p className="muted">Escolha o que medir e como agrupar. O resultado atualiza sozinho.</p>
      </div>
      <div className="explorer-grid">
        <div data-tour="builder"><QueryBuilder columns={dataset.columns} query={query} onChange={changeQuery} /></div>
        <div className="explorer-out">
          <div className="explorer-bar">
            <div className="seg" role="radiogroup" aria-label="Tipo de gráfico" data-tour="chart-types">
              {CHARTS.map((c) => (
                <button key={c.kind} role="radio" aria-checked={chart === c.kind} className={chart === c.kind ? 'on' : ''} onClick={() => setChart(c.kind)}>{c.label}</button>
              ))}
            </div>
            <div className="explorer-actions" data-tour="save">
              <button className="btn btn-quiet" onClick={download} disabled={!result}><Icon name="down" size={16} /> CSV</button>
              <button className="btn btn-primary" onClick={() => setSaving(true)} disabled={!result || !!error}><Icon name="plus" size={16} /> Salvar no dashboard</button>
            </div>
          </div>
          <div className={`explorer-chart ${loading ? 'is-loading' : ''}`} aria-busy={loading}>
            {error ? <ErrorNote error={error} /> : result ? <ResultChart key={chart} kind={chart} result={result} /> : <Spinner />}
          </div>
        </div>
      </div>
      <Dialog open={saving} onClose={() => setSaving(false)} title="Salvar no dashboard">
        <SaveWidget dashboards={dashboards} suggestedTitle={suggestedTitle} onSave={async (dashboardId, title, newName) => {
          let target = dashboardId;
          if (newName) target = (await api.createDashboard(newName)).dashboard.id;
          await api.addWidget(target, { datasetId: dataset.id, title, chart, query: ready });
          await refresh();
          setSaving(false);
          toast(`"${title}" salvo no dashboard.`);
        }} />
      </Dialog>
    </section>
  );
}

function SaveWidget({ dashboards, suggestedTitle, onSave }: {
  dashboards: DashboardSummary[];
  suggestedTitle: string;
  onSave: (dashboardId: string, title: string, newName?: string) => Promise<void>;
}) {
  const [target, setTarget] = useState(dashboards[0]?.id ?? 'new');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setBusy(true);
      setError(null);
      try {
        await onSave(target, String(f.get('title')).trim(), target === 'new' ? String(f.get('newName')).trim() : undefined);
      } catch (err) {
        setError(err);
      } finally {
        setBusy(false);
      }
    }}>
      <label>Título do gráfico<input name="title" defaultValue={suggestedTitle} required maxLength={120} /></label>
      <label>
        Dashboard
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          {dashboards.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          <option value="new">Novo dashboard…</option>
        </select>
      </label>
      {target === 'new' && <label>Nome do novo dashboard<input name="newName" required maxLength={120} /></label>}
      <ErrorNote error={error} />
      <div className="dialog-actions">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  );
}

const PAGE = 25;

function Preview({ dataset }: { dataset: Dataset }) {
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let live = true;
    api.rows(dataset.id, offset, PAGE).then((r) => live && setRows(r.rows), (e) => live && setError(e));
    return () => { live = false; };
  }, [dataset.id, offset]);

  const last = Math.min(offset + PAGE, dataset.rowCount);
  return (
    <section aria-labelledby="rows-title" data-tour="rows">
      <div className="section-head">
        <h2 id="rows-title" className="section-title">Linhas</h2>
        <div className="pager">
          <span className="muted">{num(offset + 1)}–{num(last)} de {num(dataset.rowCount)}</span>
          <button className="btn btn-quiet" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Anteriores</button>
          <button className="btn btn-quiet" disabled={last >= dataset.rowCount} onClick={() => setOffset(offset + PAGE)}>Próximas</button>
        </div>
      </div>
      <ErrorNote error={error} />
      <div className="table-wrap table-rows">
        <table>
          <thead>
            <tr>
              <th scope="col" className="n">#</th>
              {dataset.columns.map((c) => <th key={c.name} scope="col" className={c.type === 'number' ? 'n' : undefined}>{c.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((r, i) => (
              <tr key={offset + i}>
                <td className="n muted">{offset + i + 1}</td>
                {dataset.columns.map((c) => (
                  <td key={c.name} className={c.type === 'number' ? 'n' : undefined}>
                    {r[c.name] === null ? <span className="null">vazio</span> : c.type === 'date' ? date(String(r[c.name])) : cell(r[c.name])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
