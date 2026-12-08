import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { ChartKind, Dashboard, Widget } from '../types';
import { linkProps, navigate } from '../router';
import { relative } from '../format';
import { ResultChart } from '../components/Charts';
import { Dialog, ErrorNote, Icon, PageSkeleton, useToast } from '../components/ui';

const KINDS: { kind: ChartKind; label: string }[] = [
  { kind: 'bar', label: 'Barras' },
  { kind: 'line', label: 'Linha' },
  { kind: 'donut', label: 'Rosca' },
  { kind: 'table', label: 'Tabela' },
  { kind: 'kpi', label: 'Número' },
];

export function DashboardPage({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const toast = useToast();
  const [board, setBoard] = useState<Dashboard | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(() => api.dashboard(id).then((r) => setBoard(r.dashboard), setError), [id]);
  useEffect(() => {
    setBoard(null);
    setError(null);
    load();
  }, [load]);

  if (error) return <div className="page"><ErrorNote error={error} /></div>;
  if (!board) return <PageSkeleton />;

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      await Promise.all([load(), refresh()]);
      if (done) toast(done);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const move = (i: number, dir: -1 | 1) => {
    const ids = board.widgets.map((w) => w.id);
    [ids[i], ids[i + dir]] = [ids[i + dir]!, ids[i]!];
    setBoard({ ...board, widgets: ids.map((wid) => board.widgets.find((w) => w.id === wid)!) });
    act(() => api.reorderWidgets(board.id, ids));
  };

  return (
    <div className="page" data-page-ready>
      <header className="page-head">
        <div data-tour="board-title">
          <h1 className="page-title">
            <input className="title-input" defaultValue={board.name} aria-label="Nome do dashboard" maxLength={120}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== board.name && act(() => api.updateDashboard(board.id, { name: e.target.value.trim() }))}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </h1>
          <input className="sub-input" defaultValue={board.description} placeholder="Adicione uma descrição" aria-label="Descrição do dashboard" maxLength={500}
            onBlur={(e) => e.target.value.trim() !== board.description && act(() => api.updateDashboard(board.id, { description: e.target.value.trim() }))}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          <p className="page-sub">Atualizado {relative(board.updatedAt)}. Os números são recalculados toda vez que a página abre.</p>
        </div>
        <button className="btn btn-danger-quiet" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={16} /> Excluir</button>
      </header>

      {board.widgets.length === 0 ? (
        <div className="empty-board" data-tour="board-empty">
          <p>Este dashboard ainda não tem gráficos.</p>
          <p className="muted">Abra um dataset, monte uma consulta em <b>Explorar</b> e use <b>Salvar no dashboard</b>.</p>
          <a className="btn" {...linkProps('/')}>Ver datasets</a>
        </div>
      ) : (
        <div className="board" data-tour="widgets">
          {board.widgets.map((w, i) => (
            <WidgetCard key={w.id} widget={w} index={i} first={i === 0} last={i === board.widgets.length - 1}
              onMove={(dir) => move(i, dir)}
              onKind={(chart) => act(() => api.updateWidget(board.id, w.id, { chart }))}
              onRename={(title) => act(() => api.updateWidget(board.id, w.id, { title }))}
              onDelete={() => act(() => api.deleteWidget(board.id, w.id), `"${w.title}" removido.`)} />
          ))}
        </div>
      )}

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Excluir dashboard?">
        <p>"{board.name}" e seus {board.widgets.length} gráficos serão apagados. Os datasets continuam intactos.</p>
        <div className="dialog-actions">
          <button className="btn" onClick={() => setConfirmDelete(false)}>Cancelar</button>
          <button className="btn btn-danger" onClick={() => act(async () => { await api.deleteDashboard(board.id); navigate('/'); }, 'Dashboard excluído.')}>
            Excluir dashboard
          </button>
        </div>
      </Dialog>
    </div>
  );
}

function WidgetCard({ widget: w, index, first, last, onMove, onKind, onRename, onDelete }: {
  widget: Widget; index: number; first: boolean; last: boolean;
  onMove: (dir: -1 | 1) => void; onKind: (k: ChartKind) => void; onRename: (t: string) => void; onDelete: () => void;
}) {
  const wide = w.chart === 'bar' || w.chart === 'line' || w.chart === 'table';
  return (
    <article className={`widget ${wide ? 'widget-wide' : ''}`} style={{ animationDelay: `${Math.min(index, 10) * 70}ms` }}>
      <header>
        <div className="widget-title">
          <input defaultValue={w.title} aria-label="Título do gráfico" maxLength={120}
            onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== w.title && onRename(e.target.value.trim())}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          {w.datasetName && <a className="widget-source" {...linkProps(`/datasets/${w.datasetId}`)}>{w.datasetName}</a>}
        </div>
        <div className="widget-tools" {...(first ? { 'data-tour': 'widget-tools' } : {})}>
          <select aria-label="Tipo de gráfico" value={w.chart} onChange={(e) => onKind(e.target.value as ChartKind)}>
            {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
          </select>
          <button className="icon-btn" aria-label="Mover para antes" disabled={first} onClick={() => onMove(-1)}><Icon name="up" size={16} /></button>
          <button className="icon-btn" aria-label="Mover para depois" disabled={last} onClick={() => onMove(1)}><Icon name="arrowDown" size={16} /></button>
          <button className="icon-btn" aria-label="Remover gráfico" onClick={onDelete}><Icon name="trash" size={16} /></button>
        </div>
      </header>
      <div className="widget-body">
        {w.error ? <ErrorNote error={w.error} /> : w.result ? <ResultChart key={w.chart} kind={w.chart} result={w.result} /> : null}
      </div>
    </article>
  );
}
