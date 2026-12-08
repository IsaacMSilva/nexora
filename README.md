# nexora

Plataforma de análise de dados: envie uma planilha do Excel ou um CSV, veja o perfil de cada coluna, monte consultas visuais sem escrever SQL e organize os resultados em dashboards.

Projeto de portfólio de **Isaac Mangelli Silva**.

**Ver online:** https://nexora-six-gules.vercel.app (crie uma conta e use a planilha de exemplo)

![Perfil das colunas](docs/colunas.jpg)

## Funcionalidades

- **Nex, o robô guia**: na primeira visita a cada tela, um tour passo a passo destaca cada parte e explica o que fazer. Depois ele fica no canto da tela; um clique repete a explicação da página atual.
- **Planilha de exemplo**: um botão importa 1.200 vendas fictícias para testar tudo sem ter um arquivo à mão.
- **Contas**: cadastro, login e logout com sessão por cookie httpOnly.
- **Importação de planilhas**:
  - Excel: `.xlsx`, `.xls` (97–2003), `.xlsb` (binário), `.xlsm` (com macros, que **não** são executadas), modelos (`.xltx`, `.xltm`, `.xlt`) e XML 2003 (`.xml`).
  - LibreOffice/OpenOffice: `.ods` e `.fods`.
  - Texto: `.csv`, `.tsv` e `.txt`, com detecção automática do separador.
  - Em pastas com várias abas, usa a primeira que tiver cabeçalho e dados. Datas do Excel viram datas de verdade (sem erro de fuso), fórmulas entram com o último resultado salvo e células com erro (`#DIV/0!`) ficam vazias.
  - Cabeçalhos normalizados e limites de tamanho, linhas e colunas.
- **Inferência de tipos**: número (inclusive formato brasileiro `1.234,56`), data (ISO e `DD/MM/AAAA`), booleano (`sim/não`, `true/false`) e texto.
- **Perfil de colunas**: preenchidos, vazios, distintos, mínimo, máximo, média, mediana, desvio padrão, histograma, intervalo de datas e valores mais frequentes.
- **Explorador**: agrupar por coluna (com agrupamento de datas por dia, mês ou ano), até 4 métricas (contagem, soma, média, mínimo, máximo), até 10 filtros, ordenação e limite.
- **Gráficos**: barras, linha, rosca, tabela e indicador (KPI).
- **Exportação**: resultado de qualquer consulta em CSV, com proteção contra injeção de fórmulas.
- **Dashboards**: salvar consultas como widgets, renomear, trocar o tipo de gráfico, reordenar e excluir.

- **Interface animada**: gráficos que crescem e se desenham, números que contam até o valor, transições entre páginas e carregamento com esqueleto. Quem ativa "reduzir movimento" no sistema recebe a versão sem animações.

| Tour guiado | Explorador |
| --- | --- |
| ![Tour com o robô Nex](docs/tour.jpg) | ![Explorador](docs/explorar.jpg) |

| Dashboard | Login |
| --- | --- |
| ![Dashboard](docs/dashboard.jpg) | ![Tela de login](docs/login.jpg) |

## Stack

| Camada | Tecnologias |
| --- | --- |
| API | Node.js 24 (TypeScript nativo), Express 5, PostgreSQL (`pg`; PGlite no desenvolvimento), zod, helmet, express-rate-limit, multer, csv-parse, SheetJS (leitura de Excel/ODS), pino |
| Web | React 19, Vite, TypeScript, gráficos e robô próprios em SVG, animações em CSS |
| Testes | Vitest e Supertest |
| Infra | Vercel (CDN + função serverless), Neon (Postgres), Docker, GitHub Actions, CodeQL, Dependabot |

## Arquitetura

```
apps/
  api/   API REST + Postgres. No Docker também serve o front-end compilado.
    src/analytics/  leitura de CSV e de planilhas (Excel/ODS), inferência de tipos, estatísticas e montagem de consultas
    src/auth/       hash de senha (scrypt) e sessões
    src/middleware/ sessão, CSRF e rate limit guardado no banco
    src/vercel.ts   entrada da função serverless na Vercel
    src/routes/     auth, datasets, dashboards
  web/   SPA em React
samples/ gerador de dados SINTÉTICOS para testar o app
scripts/build-vercel.mjs  monta o pacote da Vercel (.vercel/output)
```

As linhas de cada dataset ficam numa tabela Postgres como `JSONB`; as consultas usam `data ->> $n` com o nome da coluna passado como **parâmetro**, nunca concatenado no SQL.

**Banco de dados:** com `DATABASE_URL` o app usa esse Postgres (em produção, o Neon). Sem ela, usa o [PGlite](https://pglite.dev), o mesmo Postgres compilado para WebAssembly rodando dentro do Node: não precisa instalar nada para desenvolver, e os testes rodam contra Postgres de verdade.

## Como rodar

Requisito: Node.js 24 ou superior.

```bash
npm install
cp .env.example .env      # opcional; os padrões funcionam em desenvolvimento
npm run dev:api           # API em http://localhost:3333
npm run dev:web           # site em http://localhost:5173
```

No desenvolvimento os dados ficam em `apps/api/data/pg` (PGlite).

Para testar, clique em **Usar planilha de exemplo** na tela inicial ou envie `samples/vendas-sinteticas.csv` (1.200 linhas geradas por `samples/generate.mjs`, que também grava a cópia usada pelo botão em `apps/web/public/exemplos/`). **São dados fictícios**, criados só para demonstração.

Para um teste maior, use `samples/pedidos-loja-ficticia.xlsx` (ou o `.csv`): 8.000 pedidos de uma loja online fictícia, de 2024 a 2025, com 20 colunas (datas com hora, valores, sim/não e campos vazios de propósito) e uma aba **Dicionário** explicando cada coluna. É gerado por `samples/generate-pedidos.mjs`.

> No Windows, se o PowerShell bloquear o `npm` ("a execução de scripts foi desabilitada"), use `npm.cmd` no lugar de `npm`.

### Docker

```bash
docker compose up --build   # http://localhost:3333
```

Os dados ficam no volume `nexora-data` (PGlite) ou num Postgres externo, se você definir `DATABASE_URL`. Atrás de HTTPS, defina `COOKIE_SECURE=true`.

### Vercel + Neon (produção)

1. Crie o projeto na Vercel e conecte este repositório (cada push no `main` publica sozinho).
2. Na aba **Storage**, adicione um banco **Neon** e conecte ao projeto. A integração cria a variável `DATABASE_URL`; nenhuma senha vai para o código.
3. O `vercel.json` já manda a Vercel rodar `npm run build:vercel`, que gera o site estático e a função da API.
4. As tabelas são criadas sozinhas na primeira requisição (migrações com lock no banco).

Na Vercel o limite de upload é 4 MB (a plataforma aceita até 4,5 MB por requisição).

### Variáveis de ambiente

Veja [.env.example](.env.example). Em produção, a única variável secreta é `DATABASE_URL`, que fica nas configurações da Vercel. Nunca coloque o `.env` no Git.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm test` | testes da API |
| `npm run typecheck` | checagem de tipos da API e do front |
| `npm run build` | build do front-end |
| `npm run build:vercel` | pacote da Vercel em `.vercel/output` |
| `npm start` | inicia a API |

## API

Todas as rotas ficam em `/api`. Rotas de dados exigem sessão.

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/health` | status |
| POST | `/auth/register` | criar conta |
| POST | `/auth/login` | entrar |
| POST | `/auth/logout` | sair |
| POST | `/auth/logout-all` | sair de todos os aparelhos |
| GET | `/auth/me` | usuário atual |
| GET | `/datasets` | listar datasets |
| GET | `/datasets/limits` | limites de envio (tamanho e linhas) |
| POST | `/datasets` | enviar planilha ou CSV (`multipart/form-data`, campo `file`) |
| GET | `/datasets/:id` | dataset com perfil das colunas |
| PATCH | `/datasets/:id` | renomear |
| DELETE | `/datasets/:id` | excluir |
| GET | `/datasets/:id/rows?offset=&limit=` | linhas paginadas |
| POST | `/datasets/:id/query` | executar consulta (`?format=csv` para baixar) |
| GET/POST | `/dashboards` | listar / criar |
| GET/PATCH/DELETE | `/dashboards/:id` | ver (com widgets calculados) / editar / excluir |
| POST | `/dashboards/:id/widgets` | adicionar widget |
| PUT | `/dashboards/:id/widgets/order` | reordenar |
| PATCH/DELETE | `/dashboards/:id/widgets/:widgetId` | editar / excluir widget |

## Segurança

Resumo abaixo; o relatório completo (o que foi verificado, corrigido e o que ainda depende de configuração) está em [SECURITY.md](SECURITY.md).

- **Senhas:** scrypt com o custo mínimo da OWASP (N=2^17) e comparação em tempo constante; contas antigas são re-hasheadas no login. O login responde igual para e-mail inexistente e senha errada.
- **Sessões:** token opaco (o banco guarda só o SHA-256), cookie `__Host-` HttpOnly, Secure e SameSite=Lax; expiração, logout e "sair de todos os aparelhos".
- **Força bruta:** limites por IP e por conta (credential stuffing), guardados no Postgres para valer entre todas as instâncias serverless; campo-armadilha contra robôs no cadastro.
- **CSRF e clickjacking:** verificação de `Origin`, CSP com `frame-ancestors 'none'`.
- **Acesso:** cada usuário só vê os próprios dados (outros recursos respondem 404); ids validados antes de ir ao banco.
- **Consultas:** validadas com zod e parametrizadas; nomes de coluna nunca entram no texto do SQL.
- **Uploads:** conteúdo real conferido (assinatura do arquivo), bloqueio de zip bombs, limites de tamanho, linhas, colunas e datasets por conta; arquivos só em memória, sem executar macros nem fórmulas. O CSV exportado neutraliza fórmulas.
- **Cabeçalhos:** CSP, HSTS, nosniff, Referrer-Policy, Permissions-Policy e COOP no site e na API; respostas da API com `Cache-Control: no-store`.
- **Logs:** sem senhas, cookies, tokens ou e-mails.
- **Contínuo:** `npm audit` e testes na CI, CodeQL semanal, Dependabot e varredura de segredos do GitHub.

## Testes

70 testes, rodando contra Postgres (PGlite), cobrindo inferência, estatísticas, leitura de CSV, leitura de planilhas em 7 formatos (com datas, abas vazias, erros de fórmula e limites), segurança das consultas, autenticação, limites de tentativas por IP e por conta, sessões, cabeçalhos, conteúdo real de uploads, zip bombs, CSRF, isolamento entre usuários, datasets, consultas, exportação e dashboards. A CI roda auditoria de dependências, tipos, testes, build, o pacote da Vercel, um teste de fumaça da imagem Docker e o CodeQL.

## Limitações

- Na Vercel, uploads de até 4 MB (limite da plataforma). Para arquivos maiores, use o Docker.
- O plano gratuito do Neon tem armazenamento limitado; por isso cada conta tem teto de datasets (`MAX_DATASETS`).
- De uma planilha com várias abas, só uma é importada por vez (a primeira com dados).
- Planilhas protegidas por senha precisam ter a senha removida antes do envio.
- O formato do Apple Numbers (`.numbers`) não é aceito; exporte para `.xlsx` antes.
- Datasets de até 100 mil linhas por padrão (configurável).

## Licença

MIT. Veja [LICENSE](LICENSE).
