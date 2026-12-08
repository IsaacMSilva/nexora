// Gera samples/pedidos-loja-ficticia.xlsx e .csv: 8.000 pedidos de uma loja online FICTÍCIA,
// com datas, números, sim/não e campos vazios, para testar o nexora com um volume maior.
// Semente fixa: sempre gera o mesmo arquivo.  Uso: node samples/generate-pedidos.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const outDir = here;
const XLSX = createRequire(resolve(here, '../apps/api/package.json'))('xlsx');

let seed = 20261208;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const weighted = (pairs) => { let r = rnd() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) if ((r -= w) <= 0) return v; return pairs[0][0]; };
const round2 = (n) => Math.round(n * 100) / 100;

const ESTADOS = [
  ['SP', 'Sudeste', 'São Paulo', 30], ['RJ', 'Sudeste', 'Rio de Janeiro', 14], ['MG', 'Sudeste', 'Belo Horizonte', 11],
  ['PR', 'Sul', 'Curitiba', 7], ['RS', 'Sul', 'Porto Alegre', 7], ['SC', 'Sul', 'Florianópolis', 5],
  ['BA', 'Nordeste', 'Salvador', 6], ['PE', 'Nordeste', 'Recife', 4], ['CE', 'Nordeste', 'Fortaleza', 4],
  ['GO', 'Centro-Oeste', 'Goiânia', 3], ['DF', 'Centro-Oeste', 'Brasília', 4], ['AM', 'Norte', 'Manaus', 2], ['PA', 'Norte', 'Belém', 2],
];
const PRODUTOS = [
  ['Eletrônicos', 'Fone Bluetooth', 189.9], ['Eletrônicos', 'Smartwatch', 649], ['Eletrônicos', 'Carregador turbo', 89.9], ['Eletrônicos', 'Caixa de som portátil', 299],
  ['Casa', 'Jogo de panelas', 459], ['Casa', 'Luminária LED', 129.9], ['Casa', 'Organizador de gavetas', 59.9],
  ['Moda', 'Tênis de corrida', 399], ['Moda', 'Mochila', 219], ['Moda', 'Jaqueta corta-vento', 279],
  ['Esporte', 'Garrafa térmica', 89.9], ['Esporte', 'Tapete de yoga', 119], ['Esporte', 'Kit halteres', 349],
  ['Livros', 'Livro de programação', 99.9], ['Livros', 'Box de ficção', 179],
  ['Mercado', 'Café especial 1kg', 74.9], ['Mercado', 'Kit chás', 49.9],
];
const CANAIS = [['Site', 45], ['App', 30], ['Marketplace', 18], ['Loja física', 7]];
const PAGAMENTOS = [['Pix', 40], ['Cartão de crédito', 45], ['Boleto', 10], ['Cartão de débito', 5]];
const STATUS = [['Entregue', 82], ['Em trânsito', 8], ['Cancelado', 6], ['Devolvido', 4]];

const N = 8000;
const inicio = Date.UTC(2024, 0, 1);
const dias = 730; // 2024 e 2025
const serial = (ms) => ms / 86400000 + 25569; // data do Excel
const pedidos = [['id_pedido', 'data_pedido', 'cliente', 'cidade', 'estado', 'regiao', 'canal', 'categoria', 'produto', 'quantidade', 'preco_unitario', 'desconto_pct', 'frete', 'total', 'pagamento', 'parcelas', 'status', 'cliente_novo', 'dias_entrega', 'avaliacao']];

for (let i = 1; i <= N; i++) {
  // Mais vendas no fim de ano e em novembro (Black Friday), crescimento ao longo do tempo.
  let d;
  do { d = Math.floor(rnd() * dias); } while (rnd() > 0.55 + d / dias * 0.3 + ([10, 11].includes(new Date(inicio + d * 864e5).getUTCMonth()) ? 0.25 : 0));
  const quando = inicio + d * 864e5 + Math.floor(rnd() * 14 + 8) * 36e5 + Math.floor(rnd() * 60) * 6e4;
  const [uf, regiao, cidade] = weighted(ESTADOS.map((e) => [e, e[3]]));
  const [categoria, produto, preco] = pick(PRODUTOS);
  const qtd = weighted([[1, 60], [2, 25], [3, 9], [4, 4], [5, 2]]);
  const desconto = weighted([[0, 55], [5, 20], [10, 15], [15, 7], [20, 3]]);
  const frete = rnd() < 0.3 ? 0 : round2(9.9 + rnd() * (regiao === 'Norte' ? 45 : regiao === 'Sudeste' ? 15 : 30));
  const total = round2(qtd * preco * (1 - desconto / 100) + frete);
  const pagamento = weighted(PAGAMENTOS);
  const status = weighted(STATUS);
  const entregue = status === 'Entregue' || status === 'Devolvido';
  const diasEntrega = entregue ? Math.max(1, Math.round((regiao === 'Sudeste' ? 3 : regiao === 'Norte' ? 9 : 5) + (rnd() - 0.4) * 4)) : null;
  // Avaliação só às vezes (como na vida real) e pior quando a entrega demora.
  const avaliacao = entregue && rnd() < 0.6 ? Math.min(5, Math.max(1, Math.round(5 - (diasEntrega - 3) * 0.35 - rnd() * 1.6))) : null;
  pedidos.push([
    `PED-${String(i).padStart(5, '0')}`,
    { t: 'n', v: serial(quando), z: 'dd/mm/yyyy hh:mm' },
    `CLI-${String(1 + Math.floor(rnd() * 2600)).padStart(4, '0')}`,
    cidade, uf, regiao, weighted(CANAIS), categoria, produto, qtd, preco, desconto, frete, total, pagamento,
    pagamento === 'Cartão de crédito' ? weighted([[1, 35], [2, 15], [3, 20], [6, 18], [10, 12]]) : 1,
    status, rnd() < 0.32 ? 'sim' : 'não', diasEntrega, avaliacao,
  ]);
}
// Ordena por data, como um export de banco faria.
const header = pedidos.shift();
pedidos.sort((a, b) => a[1].v - b[1].v);
pedidos.forEach((r, i) => (r[0] = `PED-${String(i + 1).padStart(5, '0')}`));

const dicionario = [
  ['coluna', 'tipo', 'descrição'],
  ['id_pedido', 'texto', 'Código único do pedido'],
  ['data_pedido', 'data e hora', 'Quando o pedido foi feito (jan/2024 a dez/2025)'],
  ['cliente', 'texto', 'Código do cliente (fictício); o mesmo cliente aparece em vários pedidos'],
  ['cidade / estado / regiao', 'texto', 'Local de entrega'],
  ['canal', 'texto', 'Site, App, Marketplace ou Loja física'],
  ['categoria / produto', 'texto', '6 categorias e 17 produtos'],
  ['quantidade', 'número', 'Unidades no pedido'],
  ['preco_unitario', 'número', 'Preço de tabela em R$'],
  ['desconto_pct', 'número', 'Desconto aplicado, em %'],
  ['frete', 'número', 'Valor do frete em R$ (0 = frete grátis)'],
  ['total', 'número', 'quantidade × preço × (1 − desconto) + frete'],
  ['pagamento / parcelas', 'texto / número', 'Forma de pagamento e número de parcelas'],
  ['status', 'texto', 'Entregue, Em trânsito, Cancelado ou Devolvido'],
  ['cliente_novo', 'sim/não', 'Primeira compra do cliente'],
  ['dias_entrega', 'número (pode ser vazio)', 'Vazio quando o pedido não foi entregue'],
  ['avaliacao', 'número 1 a 5 (pode ser vazio)', 'Nota do cliente; nem todo mundo avalia'],
  [],
  ['Todos os dados são FICTÍCIOS, gerados por computador só para testes.'],
];

const wb = XLSX.utils.book_new();
const ws = XLSX.utils.aoa_to_sheet([header, ...pedidos]);
ws['!cols'] = header.map((h) => ({ wch: Math.max(10, h.length + 2) }));
ws['!autofilter'] = { ref: ws['!ref'] };
XLSX.utils.book_append_sheet(wb, ws, 'Pedidos');
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(dicionario), 'Dicionário');
mkdirSync(outDir, { recursive: true });
XLSX.writeFile(wb, `${outDir}/pedidos-loja-ficticia.xlsx`, { compression: true });
// No CSV a data vai em ISO (AAAA-MM-DD HH:MM), o formato que qualquer sistema entende.
const iso = (v) => new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 16).replace('T', ' ');
const csvRows = [header, ...pedidos.map((r) => r.map((c, i) => (i === 1 ? iso(c.v) : c)))];
const csvBook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(csvBook, XLSX.utils.aoa_to_sheet(csvRows), 'Pedidos');
XLSX.writeFile(csvBook, `${outDir}/pedidos-loja-ficticia.csv`, { bookType: 'csv', FS: ',' });
console.log(`${pedidos.length} pedidos gerados`);
