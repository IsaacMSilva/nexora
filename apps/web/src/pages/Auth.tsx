import { useId, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { User } from '../types';
import { Icon, type IconName } from '../components/ui';
import { Robot } from '../components/Robot';

const FEATURES: { icon: IconName; text: string }[] = [
  { icon: 'spark', text: 'Perfil automático de cada coluna' },
  { icon: 'chart', text: 'Perguntas sem SQL, com gráfico na hora' },
  { icon: 'board', text: 'Dashboards que se recalculam sozinhos' },
];

export function AuthPage({ onAuth }: { onAuth: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')), password = String(f.get('password'));
    setBusy(true);
    setError(null);
    try {
      const { user } = mode === 'login' ? await api.login(email, password) : await api.register(String(f.get('name')), email, password, String(f.get('website') ?? ''));
      onAuth(user);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Algo deu errado.'));
    } finally {
      setBusy(false);
    }
  }

  const issue = (field: string) => error?.issues.find((i) => i.path === field)?.message;
  const register = mode === 'register';

  return (
    <main className="auth">
      <section className="auth-intro">
        <div className="aurora" aria-hidden="true"><i /><i /><i /></div>
        <div className="auth-intro-inner">
          <Logo light />
          <h2 className="auth-pitch">Envie uma planilha. Entenda seus dados em segundos.</h2>
          <ul className="auth-features">
            {FEATURES.map((f, i) => (
              <li key={f.text} style={{ animationDelay: `${300 + i * 120}ms` }}>
                <span><Icon name={f.icon} size={16} /></span>
                {f.text}
              </li>
            ))}
          </ul>
          <Showcase />
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card" key={mode}>
          <div className="auth-hello">
            <Robot size={58} mood="wave" />
            <p className="auth-hello-bubble">{register ? 'Que bom te ver! Crie sua conta e eu te mostro tudo.' : 'Oi! Sou o Nex. Entre e eu te ajudo com seus dados.'}</p>
          </div>
          <h1>{register ? 'Criar conta' : 'Entrar'}</h1>
          <p className="auth-sub">{register ? 'Leva menos de um minuto.' : 'Bem-vindo de volta.'}</p>
          <form onSubmit={submit} noValidate>
            {register && (
              <label>
                Nome
                <input name="name" autoComplete="name" required minLength={2} aria-invalid={!!issue('name')} placeholder="Como quer ser chamado" />
                {issue('name') && <small className="field-error">{issue('name')}</small>}
              </label>
            )}
            {register && (
              // Armadilha para robôs: invisível e fora da ordem de tabulação; pessoas nunca preenchem.
              <div className="visually-hidden" aria-hidden="true">
                <label>
                  Site
                  <input name="website" tabIndex={-1} autoComplete="off" />
                </label>
              </div>
            )}
            <label>
              E-mail
              <input name="email" type="email" autoComplete="email" required aria-invalid={!!issue('email')} placeholder="voce@exemplo.com" />
              {issue('email') && <small className="field-error">{issue('email')}</small>}
            </label>
            <label>
              Senha
              <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required
                minLength={register ? 10 : 1} aria-invalid={!!issue('password')} />
              {register && !issue('password') && <small className="hint">Pelo menos 10 caracteres.</small>}
              {issue('password') && <small className="field-error">{issue('password')}</small>}
            </label>
            {error && !error.issues.length && <p className="error-note" role="alert"><Icon name="alert" size={16} /> {error.message}</p>}
            <button className="btn btn-primary btn-lg" disabled={busy}>
              {busy ? <><span className="spinner spinner-sm" aria-hidden="true" /> Aguarde…</> : <>{register ? 'Criar conta' : 'Entrar'} <Icon name="arrow" size={16} /></>}
            </button>
          </form>
          <p className="auth-switch">
            {register ? 'Já tem conta?' : 'Ainda não tem conta?'}{' '}
            <button className="link" onClick={() => { setMode(register ? 'login' : 'register'); setError(null); }}>
              {register ? 'Entrar' : 'Criar conta grátis'}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}

/** Ilustração animada do produto: um histograma, uma linha e um indicador. */
function Showcase() {
  const id = useId().replace(/:/g, '');
  return (
    <div className="showcase" aria-hidden="true">
      <div className="showcase-card showcase-main">
        <div className="showcase-head"><b>receita</b><span>número</span></div>
        <div className="showcase-histo">
          {[30, 48, 66, 84, 100, 86, 68, 50, 36, 24, 15, 9].map((h, i) => (
            <span key={i} style={{ height: `${h}%`, animationDelay: `${500 + i * 60}ms` }} />
          ))}
          <i />
        </div>
      </div>
      <div className="showcase-card showcase-line">
        <div className="showcase-head"><b>por mês</b></div>
        <svg viewBox="0 0 200 70" preserveAspectRatio="none">
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#7c8cff" stopOpacity="0.5" />
              <stop offset="1" stopColor="#7c8cff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className="showcase-area" d="M0 55 L25 48 L50 52 L75 34 L100 38 L125 22 L150 28 L175 12 L200 16 L200 70 L0 70Z" fill={`url(#${id})`} />
          <path className="showcase-path" pathLength={1} d="M0 55 L25 48 L50 52 L75 34 L100 38 L125 22 L150 28 L175 12 L200 16" fill="none" stroke="#9aa8ff" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="showcase-card showcase-kpi">
        <span>linhas analisadas</span>
        <b>1.200</b>
      </div>
    </div>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <span className={`logo ${light ? 'logo-light' : ''}`}>
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4a63ff" />
            <stop offset="1" stopColor="#8b5cf6" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
        <rect x="7" y="17" width="4" height="8" rx="1.5" fill="#fff" />
        <rect x="14" y="9" width="4" height="16" rx="1.5" fill="#fff" />
        <rect x="21" y="13" width="4" height="12" rx="1.5" fill="#fff" opacity="0.85" />
        <rect x="6" y="12" width="20" height="2" rx="1" fill="#ffb020" />
      </svg>
      nexora
    </span>
  );
}
