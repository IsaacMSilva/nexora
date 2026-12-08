import { useState, type ReactNode } from 'react';
import type { DashboardSummary, DatasetSummary, User } from '../types';
import { linkProps, type Route } from '../router';
import { Logo } from '../pages/Auth';
import { Icon } from './ui';

interface Props {
  user: User;
  route: Route;
  datasets: DatasetSummary[];
  dashboards: DashboardSummary[];
  onLogout: () => void;
  children: ReactNode;
}

export function Shell({ user, route, datasets, dashboards, onLogout, children }: Props) {
  const [open, setOpen] = useState(false);
  const active = (name: string, id?: string) => route.name === name && (!id || ('id' in route && route.id === id));
  return (
    <div className="shell">
      <a href="#main" className="skip">Pular para o conteúdo</a>
      <header className="topbar">
        <a {...linkProps('/')} className="topbar-logo"><Logo /></a>
        <button className="icon-btn" aria-label="Abrir navegação" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="menu" />
        </button>
      </header>
      <nav className={`rail ${open ? 'rail-open' : ''}`} aria-label="Navegação principal" onClick={(e) => (e.target as HTMLElement).closest('a') && setOpen(false)}>
        <a {...linkProps('/')} className="rail-logo"><Logo light /></a>
        <a {...linkProps('/')} className={`rail-link ${active('home') ? 'on' : ''}`} aria-current={active('home') ? 'page' : undefined}>
          <Icon name="home" size={17} /><span>Visão geral</span>
        </a>

        <h2>Datasets <b>{datasets.length}</b></h2>
        {datasets.length === 0 && <p className="rail-empty">Nenhum ainda.</p>}
        <ul>
          {datasets.map((d) => (
            <li key={d.id}>
              <a {...linkProps(`/datasets/${d.id}`)} className={`rail-link ${active('dataset', d.id) ? 'on' : ''}`} aria-current={active('dataset', d.id) ? 'page' : undefined}>
                <Icon name="table" size={16} />
                <span>{d.name}</span>
              </a>
            </li>
          ))}
        </ul>

        <h2>Dashboards <b>{dashboards.length}</b></h2>
        {dashboards.length === 0 && <p className="rail-empty">Nenhum ainda.</p>}
        <ul>
          {dashboards.map((d) => (
            <li key={d.id}>
              <a {...linkProps(`/dashboards/${d.id}`)} className={`rail-link ${active('dashboard', d.id) ? 'on' : ''}`} aria-current={active('dashboard', d.id) ? 'page' : undefined}>
                <Icon name="board" size={16} />
                <span>{d.name}</span>
              </a>
            </li>
          ))}
        </ul>

        <div className="rail-user">
          <span className="avatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase()}</span>
          <span className="rail-user-name">
            {user.name}
            <small>{user.email}</small>
          </span>
          <button className="icon-btn" onClick={onLogout} aria-label="Sair" title="Sair"><Icon name="out" /></button>
        </div>
      </nav>
      {open && <div className="rail-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}
      <main id="main" className="content" tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>{children}</main>
    </div>
  );
}
