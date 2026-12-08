import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, setUnauthorizedHandler } from './api';
import type { DashboardSummary, DatasetSummary, User } from './types';
import { linkProps, navigate, useRoute } from './router';
import { Shell } from './components/Shell';
import { Spinner, useToast } from './components/ui';
import { Guide } from './components/Guide';
import { AuthPage, Logo } from './pages/Auth';
import { HomePage } from './pages/Home';
import { DatasetPage } from './pages/DatasetPage';
import { DashboardPage } from './pages/DashboardPage';

export function App() {
  const route = useRoute();
  const toast = useToast();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [bootError, setBootError] = useState<string | null>(null);
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [dashboards, setDashboards] = useState<DashboardSummary[]>([]);

  // 401 = não logado (vai para o login); qualquer outro erro = servidor indisponível.
  const boot = useCallback(() => {
    setBootError(null);
    api.me().then(
      (r) => setUser(r.user),
      (e) => (e instanceof ApiError && e.status === 401 ? setUser(null) : setBootError(e.message)),
    );
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      toast('Sua sessão expirou. Entre novamente.', 'error');
    });
    boot();
  }, [toast, boot]);

  const refresh = useCallback(async () => {
    const [d, b] = await Promise.all([api.datasets(), api.dashboards()]);
    setDatasets(d.datasets);
    setDashboards(b.dashboards);
  }, []);

  useEffect(() => {
    if (user) refresh().catch((e) => toast(e.message, 'error'));
  }, [user, refresh, toast]);

  if (bootError)
    return (
      <div className="boot">
        <div className="boot-error">
          <h1>Não foi possível falar com o servidor</h1>
          <p className="muted">{bootError}</p>
          <button className="btn btn-primary" onClick={boot}>Tentar de novo</button>
        </div>
      </div>
    );
  if (user === undefined) return <div className="boot"><Logo /><Spinner /></div>;
  if (user === null) return <AuthPage onAuth={setUser} />;

  const logout = async (everywhere: boolean) => {
    await (everywhere ? api.logoutAll() : api.logout()).catch(() => {});
    setUser(null);
    setDatasets([]);
    setDashboards([]);
    navigate('/');
  };

  // A chave muda a cada rota: a página nova entra com animação.
  const routeKey = 'id' in route ? `${route.name}-${route.id}` : route.name;
  return (
    <Shell user={user} route={route} datasets={datasets} dashboards={dashboards} onLogout={logout}>
      <div className="route" key={routeKey}>
        {route.name === 'home' && <HomePage user={user} datasets={datasets} dashboards={dashboards} refresh={refresh} />}
        {route.name === 'dataset' && <DatasetPage id={route.id} dashboards={dashboards} refresh={refresh} />}
        {route.name === 'dashboard' && <DashboardPage id={route.id} refresh={refresh} />}
        {route.name === 'notFound' && (
          <div className="page">
            <h1 className="page-title">Página não encontrada</h1>
            <p><a {...linkProps('/')}>Voltar para a visão geral</a></p>
          </div>
        )}
      </div>
      <Guide userId={user.id} page={route.name === 'notFound' ? null : route.name} />
    </Shell>
  );
}
