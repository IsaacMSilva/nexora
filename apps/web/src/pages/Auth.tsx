import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { User } from '../types';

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
      const { user } = mode === 'login' ? await api.login(email, password) : await api.register(String(f.get('name')), email, password);
      onAuth(user);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Algo deu errado.'));
    } finally {
      setBusy(false);
    }
  }

  const issue = (field: string) => error?.issues.find((i) => i.path === field)?.message;

  return (
    <main className="auth">
      <section className="auth-intro" aria-hidden="true">
        <Logo />
        <p className="auth-pitch">Envie uma planilha. Veja a forma de cada coluna. Pergunte aos dados sem escrever SQL.</p>
        <div className="auth-specimen">
          {[34, 52, 71, 88, 100, 82, 64, 47, 30, 22, 15, 9].map((h, i) => (
            <span key={i} style={{ height: `${h}%` }} />
          ))}
          <i style={{ left: '37%' }} />
        </div>
        <p className="auth-caption">Distribuição de uma coluna numérica. A linha âmbar marca a mediana.</p>
      </section>

      <section className="auth-panel">
        <h1>{mode === 'login' ? 'Entrar' : 'Criar conta'}</h1>
        <form onSubmit={submit} noValidate>
          {mode === 'register' && (
            <label>
              Nome
              <input name="name" autoComplete="name" required minLength={2} aria-invalid={!!issue('name')} />
              {issue('name') && <small className="field-error">{issue('name')}</small>}
            </label>
          )}
          <label>
            E-mail
            <input name="email" type="email" autoComplete="email" required aria-invalid={!!issue('email')} />
            {issue('email') && <small className="field-error">{issue('email')}</small>}
          </label>
          <label>
            Senha
            <input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required
              minLength={mode === 'register' ? 10 : 1} aria-invalid={!!issue('password')} />
            {mode === 'register' && !issue('password') && <small className="hint">Pelo menos 10 caracteres.</small>}
            {issue('password') && <small className="field-error">{issue('password')}</small>}
          </label>
          {error && !error.issues.length && <p className="error-note" role="alert">{error.message}</p>}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Aguarde…' : mode === 'login' ? 'Entrar' : 'Criar conta'}</button>
        </form>
        <p className="auth-switch">
          {mode === 'login' ? 'Ainda não tem conta?' : 'Já tem conta?'}{' '}
          <button className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>
            {mode === 'login' ? 'Criar conta' : 'Entrar'}
          </button>
        </p>
      </section>
    </main>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="var(--ink)" />
        <rect x="7" y="17" width="4" height="8" rx="1" fill="var(--c1)" />
        <rect x="14" y="9" width="4" height="16" rx="1" fill="var(--c1)" />
        <rect x="21" y="13" width="4" height="12" rx="1" fill="var(--c1)" />
        <rect x="6" y="12" width="20" height="2" rx="1" fill="var(--amber)" />
      </svg>
      nexora
    </span>
  );
}
