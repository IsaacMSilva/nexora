import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { DashboardSummary, DatasetSummary, User } from '../types';
import { navigate, linkProps } from '../router';
import { num, plural, relative } from '../format';
import { CountUp, ErrorNote, Icon, useToast, type IconName } from '../components/ui';
import { startTour } from '../components/Guide';

interface Props {
  user: User;
  datasets: DatasetSummary[];
  dashboards: DashboardSummary[];
  refresh: () => Promise<void>;
}

/** Mesmos formatos aceitos pela API (apps/api/src/analytics/spreadsheet.ts). */
const ACCEPT = [
  '.csv', '.tsv', '.txt', '.xlsx', '.xlsm', '.xlsb', '.xls', '.xltx', '.xltm', '.xlt', '.xml', '.ods', '.fods',
  'text/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.spreadsheet',
].join(',');

const SAMPLE ={ url: '/exemplos/vendas-sinteticas.csv', name: 'vendas-sinteticas.csv' };

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

export function HomePage({ user, datasets, dashboards, refresh }: Props) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [boardError, setBoardError] = useState<unknown>(null);
  const [maxMb, setMaxMb] = useState<number | null>(null);

  useEffect(() => {
    api.limits().then((l) => setMaxMb(l.maxUploadMb), () => {});
  }, []);

  async function send(file: File | undefined) {
    if (!file) return;
    // Avisa antes de enviar: o servidor recusaria do mesmo jeito, mas assim a pessoa não espera à toa.
    if (maxMb && file.size > maxMb * 1024 * 1024) {
      setError(new Error(`O arquivo tem ${(file.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB; o limite é ${maxMb} MB. Salve só a aba que importa ou remova colunas que não vai usar.`));
      if (input.current) input.current.value = '';
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { dataset } = await api.uploadDataset(file);
      await refresh();
      toast(`"${dataset.name}" importado: ${plural(dataset.rowCount, 'linha', 'linhas')}.`);
      navigate(`/datasets/${dataset.id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function loadSample() {
    try {
      const res = await fetch(SAMPLE.url);
      if (!res.ok) throw new Error('Não foi possível carregar a planilha de exemplo.');
      await send(new File([await res.blob()], SAMPLE.name, { type: 'text/csv' }));
    } catch (err) {
      setError(err);
    }
  }

  async function createBoard(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get('name') ?? '').trim();
    setBoardError(null);
    try {
      const { dashboard } = await api.createDashboard(name);
      await refresh();
      form.reset();
      navigate(`/dashboards/${dashboard.id}`);
    } catch (err) {
      setBoardError(err);
    }
  }

  const stats: { icon: IconName; label: string; value: number }[] = [
    { icon: 'table', label: 'datasets', value: datasets.length },
    { icon: 'rows', label: 'linhas analisadas', value: datasets.reduce((a, d) => a + d.rowCount, 0) },
    { icon: 'board', label: 'dashboards', value: dashboards.length },
    { icon: 'chart', label: 'gráficos salvos', value: dashboards.reduce((a, d) => a + d.widgetCount, 0) },
  ];

  return (
    <div className="page home" data-page-ready>
      <header className="hero">
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-text">
          <p className="hero-kicker">{greeting()}, {user.name.split(' ')[0]}</p>
          <h1 className="hero-title">{datasets.length ? 'O que vamos descobrir hoje?' : 'Vamos analisar sua primeira planilha?'}</h1>
          <p className="hero-sub">Envie uma planilha do Excel ou um CSV e o nexora mostra o perfil de cada coluna, responde perguntas com gráficos e guarda tudo em dashboards.</p>
        </div>
        <div className="hero-actions">
          <button className="btn btn-light" onClick={() => input.current?.click()} disabled={busy}><Icon name="upload" size={16} /> Enviar planilha</button>
          <button className="btn btn-ghost-light" onClick={startTour}><Icon name="help" size={16} /> Fazer o tour</button>
        </div>
      </header>

      <div className="stats" data-tour="stats">
        {stats.map((s, i) => (
          <div className="stat" key={s.label} style={{ animationDelay: `${i * 70}ms` }}>
            <span className="stat-icon"><Icon name={s.icon} size={18} /></span>
            <strong><CountUp value={s.value} format={num} /></strong>
            <span>{s.label}</span>
          </div>
        ))}
      </div>

      <div className="upload-row">
        <label
          data-tour="drop"
          className={`drop ${drag ? 'drop-on' : ''} ${busy ? 'drop-busy' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); send(e.dataTransfer.files[0]); }}
        >
          <input ref={input} type="file" accept={ACCEPT} className="visually-hidden" disabled={busy} onChange={(e) => send(e.target.files?.[0])} />
          <span className="drop-icon"><Icon name="upload" size={26} /></span>
          <span className="drop-text">
            <strong>{busy ? 'Lendo o arquivo e calculando o perfil das colunas…' : drag ? 'Pode soltar!' : 'Solte sua planilha aqui ou clique para escolher'}</strong>
            <span>Excel (.xlsx, .xls, .xlsb, .xlsm), LibreOffice (.ods), CSV, TSV ou TXT. Em planilhas com várias abas, eu uso a primeira que tiver dados.{maxMb ? ` Até ${maxMb} MB.` : ''}</span>
            <span className="drop-formats" aria-hidden="true">
              {['XLSX', 'XLS', 'XLSB', 'ODS', 'CSV'].map((f) => <i key={f}>{f}</i>)}
            </span>
          </span>
          {busy && <span className="drop-progress" aria-hidden="true"><i /></span>}
        </label>
        <button className="sample" data-tour="sample" onClick={loadSample} disabled={busy}>
          <span className="sample-icon"><Icon name="file" size={22} /></span>
          <strong>Usar planilha de exemplo</strong>
          <span>1.200 vendas fictícias para testar</span>
        </button>
      </div>
      <ErrorNote error={error} />

      <div className="home-grid">
        <section className="panel" aria-labelledby="ds-title" data-tour="datasets">
          <div className="panel-head">
            <h2 id="ds-title" className="section-title">Datasets</h2>
            <span className="pill">{datasets.length}</span>
          </div>
          {datasets.length === 0 ? (
            <div className="empty">
              <Icon name="table" size={28} />
              <p>Quando você enviar o primeiro arquivo, ele aparece aqui com o número de linhas e colunas.</p>
            </div>
          ) : (
            <ul className="list">
              {datasets.map((d, i) => (
                <li key={d.id} style={{ animationDelay: `${i * 50}ms` }}>
                  <a {...linkProps(`/datasets/${d.id}`)}>
                    <span className="list-icon"><Icon name="table" size={17} /></span>
                    <span className="list-name">{d.name}</span>
                    <span className="list-meta">{plural(d.rowCount, 'linha', 'linhas')}, {plural(d.columnCount, 'coluna', 'colunas')}</span>
                    <span className="list-when">{relative(d.createdAt)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel" aria-labelledby="db-title" data-tour="dashboards">
          <div className="panel-head">
            <h2 id="db-title" className="section-title">Dashboards</h2>
            <span className="pill">{dashboards.length}</span>
          </div>
          <form className="inline-form" onSubmit={createBoard}>
            <label className="visually-hidden" htmlFor="new-board">Nome do novo dashboard</label>
            <input id="new-board" name="name" placeholder="Nome do novo dashboard" required maxLength={120} />
            <button className="btn btn-primary"><Icon name="plus" size={16} /> Criar</button>
          </form>
          <ErrorNote error={boardError} />
          {dashboards.length === 0 ? (
            <div className="empty">
              <Icon name="board" size={28} />
              <p>Um dashboard junta gráficos de um ou mais datasets numa mesma tela.</p>
            </div>
          ) : (
            <ul className="list">
              {dashboards.map((d, i) => (
                <li key={d.id} style={{ animationDelay: `${i * 50}ms` }}>
                  <a {...linkProps(`/dashboards/${d.id}`)}>
                    <span className="list-icon list-icon-alt"><Icon name="board" size={17} /></span>
                    <span className="list-name">{d.name}</span>
                    <span className="list-meta">{plural(d.widgetCount, 'gráfico', 'gráficos')}</span>
                    <span className="list-when">{relative(d.updatedAt)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
