// Gera samples/vendas-sinteticas.csv: dados SINTÉTICOS, criados só para testar o nexora.
// Nada aqui representa uma empresa ou venda real. A semente fixa faz o arquivo sair sempre igual.
// Uso: node samples/generate.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const regions = ['Sudeste', 'Sul', 'Nordeste', 'Centro-Oeste', 'Norte'];
const weights = [0.42, 0.2, 0.2, 0.1, 0.08];
const products = [
  ['Café especial 250g', 'Bebidas', 38.9],
  ['Chá verde 100g', 'Bebidas', 21.5],
  ['Granola 500g', 'Mercearia', 27.0],
  ['Mel orgânico 300g', 'Mercearia', 44.9],
  ['Caneca de cerâmica', 'Utensílios', 59.0],
  ['Prensa francesa', 'Utensílios', 129.0],
];
const channels = ['Loja online', 'Marketplace', 'Loja física'];

const region = () => {
  let r = rand();
  for (let i = 0; i < regions.length; i++) if ((r -= weights[i]) < 0) return regions[i];
  return regions[0];
};

const rows = [['data', 'regiao', 'canal', 'produto', 'categoria', 'quantidade', 'preco_unitario', 'receita', 'cliente_novo']];
const start = Date.UTC(2025, 0, 1);
for (let i = 0; i < 1200; i++) {
  const day = Math.floor(rand() * 365);
  const date = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
  const [name, category, price] = pick(products);
  const qty = 1 + Math.floor(rand() ** 2 * 6);
  const revenue = (qty * price).toFixed(2);
  const missing = rand() < 0.02; // ~2% sem canal, para mostrar colunas incompletas
  rows.push([date, region(), missing ? '' : pick(channels), name, category, qty, price.toFixed(2), revenue, rand() < 0.3 ? 'sim' : 'não']);
}

// Uma cópia vai para o front-end, que oferece o botão "Usar planilha de exemplo".
const csv = rows.map((r) => r.join(',')).join('\n') + '\n';
for (const path of ['./vendas-sinteticas.csv', '../apps/web/public/exemplos/vendas-sinteticas.csv']) {
  const out = fileURLToPath(new URL(path, import.meta.url));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, csv);
  console.log(`gerado ${out} (${rows.length - 1} linhas)`);
}
