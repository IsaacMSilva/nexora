import { defineConfig } from 'vitest/config';

// O hash de senha usa o custo da OWASP (~0,3 s por cálculo); testes com vários logins precisam de folga.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 30_000 } });
