# nexora

Plataforma de análise de dados: envie uma planilha do Excel ou um CSV, veja o perfil de cada coluna, monte consultas visuais sem escrever SQL e organize os resultados em dashboards.

Projeto de portfólio de **Isaac Mangelli Silva**.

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
| API | Node.js 24 (TypeScript nativo), Express 5, `node:sqlite`, zod, helmet, express-rate-limit, multer, csv-parse, SheetJS (leitura de Excel/ODS), pino |
| Web | React 19, Vite, TypeScript, gráficos e robô próprios em SVG, animações em CSS |
| Testes | Vitest e Supertest |
| Infra | Docker (multi-stage), docker-compose, GitHub Actions |

## Arquitetura

```
apps/
  api/   API REST + SQLite. Em produção também serve o front-end compilado.
    src/analytics/  leitura de CSV e de planilhas (Excel/ODS), inferência de tipos, estatísticas e montagem de consultas
    src/auth/       hash de senha (scrypt) e sessões
    src/routes/     auth, datasets, dashboards
  web/   SPA em React
samples/ gerador de dados SINTÉTICOS para testar o app
```

As linhas de cada dataset ficam em uma tabela SQLite como JSON; as consultas usam `json_extract` com o caminho da coluna passado como **parâmetro**, nunca concatenado no SQL.

## Como rodar

Requisito: Node.js 24 ou superior.

```bash
npm install
cp .env.example .env      # opcional; os padrões funcionam em desenvolvimento
npm run dev:api           # API em http://localhost:3333
npm run dev:web           # site em http://localhost:5173
```

Para testar, clique em **Usar planilha de exemplo** na tela inicial ou envie `samples/vendas-sinteticas.csv` (1.200 linhas geradas por `samples/generate.mjs`, que também grava a cópia usada pelo botão em `apps/web/public/exemplos/`). **São dados fictícios**, criados só para demonstração.

> No Windows, se o PowerShell bloquear o `npm` ("a execução de scripts foi desabilitada"), use `npm.cmd` no lugar de `npm`.

### Docker

```bash
docker compose up --build   # http://localhost:3333
```

Os dados ficam no volume `nexora-data`. Atrás de HTTPS, defina `COOKIE_SECURE=true` e `APP_ORIGINS` com o endereço público.

### Variáveis de ambiente

Veja [.env.example](.env.example). Nenhuma chave externa é necessária.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm test` | testes da API |
| `npm run typecheck` | checagem de tipos da API e do front |
| `npm run build` | build do front-end |
| `npm start` | inicia a API |

## API

Todas as rotas ficam em `/api`. Rotas de dados exigem sessão.

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/health` | status |
| POST | `/auth/register` | criar conta |
| POST | `/auth/login` | entrar |
| POST | `/auth/logout` | sair |
| GET | `/auth/me` | usuário atual |
| GET | `/datasets` | listar datasets |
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

- Senhas com scrypt e comparação em tempo constante; login responde igual para e-mail inexistente e senha errada.
- Sessões opacas: o banco guarda só o hash SHA-256 do token; cookie httpOnly, SameSite=Lax e Secure em produção.
- Proteção CSRF por verificação de `Origin`; rate limit nas rotas de autenticação.
- Cada usuário só acessa os próprios dados (recursos de outros retornam 404).
- Planilhas são lidas sem executar macros nem recalcular fórmulas, com limite de tamanho, linhas e colunas.
- Consultas validadas com zod e parametrizadas; CSV exportado neutraliza fórmulas (`=`, `+`, `-`, `@`).
- Cabeçalhos de segurança com helmet (CSP restritiva); logs sem cookies nem senhas.

## Testes

56 testes cobrindo inferência, estatísticas, leitura de CSV, leitura de planilhas em 7 formatos (com datas, abas vazias, erros de fórmula e limites), segurança das consultas, autenticação, CSRF, isolamento entre usuários, datasets, consultas, exportação e dashboards. A CI roda auditoria de dependências, tipos, testes, build e um teste de fumaça da imagem Docker.

## Limitações

- SQLite atende bem um único servidor; para vários servidores seria preciso migrar para Postgres.
- De uma planilha com várias abas, só uma é importada por vez (a primeira com dados).
- Planilhas protegidas por senha precisam ter a senha removida antes do envio.
- O formato do Apple Numbers (`.numbers`) não é aceito; exporte para `.xlsx` antes.
- Datasets de até 100 mil linhas por padrão (configurável).

## Licença

MIT. Veja [LICENSE](LICENSE).
