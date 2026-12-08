import { useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { DashboardSummary, DatasetSummary, User } from '../types';
import { navigate, linkProps } from '../router';
import { plural, relative } from '../format';
import { ErrorNote, Icon, useToast } from '../components/ui';

interface Props {
  user: User;
  datasets: DatasetSummary[];
  dashboards: DashboardSummary[];
  refresh: () => Promise<void>;
}

export function HomePage({ user, datasets, dashboards, refresh }: Props) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [boardError, setBoardError] = useState<unknown>(null);

  async function send(file: File | undefined) {
    if (!file) return;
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

  return (
    <div className="page home">
      <h1 className="page-title">Olá, {user.name.split(' ')[0]}</h1>

      <label
        className={`drop ${drag ? 'drop-on' : ''} ${busy ? 'drop-busy' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); send(e.dataTransfer.files[0]); }}
      >
        <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv" className="visually-hidden" disabled={busy} onChange={(e) => send(e.target.files?.[0])} />
        <span className="drop-icon"><Icon name="upload" size={26} /></span>
        <span className="drop-text">
          <strong>{busy ? 'Lendo o arquivo e calculando o perfil das colunas…' : 'Solte um CSV aqui ou clique para escolher'}</strong>
          <span>Separador por vírgula, ponto e vírgula ou tab. Números em 1.234,56 ou 1234.56 e datas em AAAA-MM-DD ou DD/MM/AAAA são reconhecidos.</span>
        </span>
      </label>
      <ErrorNote error={error} />

      <div className="home-grid">
        <section aria-labelledby="ds-title">
          <h2 id="ds-title" className="section-title">Datasets</h2>
          {datasets.length === 0 ? (
            <p className="empty">Quando você enviar o primeiro arquivo, ele aparece aqui com o número de linhas e colunas.</p>
          ) : (
            <ul className="list">
              {datasets.map((d) => (
                <li key={d.id}>
                  <a {...linkProps(`/datasets/${d.id}`)}>
                    <span className="list-name">{d.name}</span>
                    <span className="list-meta">{plural(d.rowCount, 'linha', 'linhas')}, {plural(d.columnCount, 'coluna', 'colunas')}</span>
                    <span className="list-when">{relative(d.createdAt)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="db-title">
          <h2 id="db-title" className="section-title">Dashboards</h2>
          <form className="inline-form" onSubmit={createBoard}>
            <label className="visually-hidden" htmlFor="new-board">Nome do novo dashboard</label>
            <input id="new-board" name="name" placeholder="Nome do novo dashboard" required maxLength={120} />
            <button className="btn"><Icon name="plus" size={16} /> Criar</button>
          </form>
          <ErrorNote error={boardError} />
          {dashboards.length === 0 ? (
            <p className="empty">Um dashboard junta gráficos de um ou mais datasets numa mesma tela.</p>
          ) : (
            <ul className="list">
              {dashboards.map((d) => (
                <li key={d.id}>
                  <a {...linkProps(`/dashboards/${d.id}`)}>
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
