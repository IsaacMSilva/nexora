# Segurança do nexora

Relatório da auditoria feita em 08/12/2026, quando o app foi preparado para rodar na Vercel com banco Neon. Nenhum sistema é invulnerável; este documento diz o que foi verificado, o que foi corrigido e o que ainda depende de configuração externa.

**Como reportar uma vulnerabilidade:** abra um [alerta privado de segurança](https://github.com/IsaacMSilva/nexora/security/advisories/new) no GitHub. Não publique detalhes em issues abertas.

## A. Vulnerabilidades encontradas

| # | Vulnerabilidade | Gravidade | Onde | Impacto possível |
| --- | --- | --- | --- | --- |
| 1 | Rate limit guardado em memória | Alta | `routes/auth.ts` | Na Vercel cada requisição pode cair numa instância diferente; o limite contra força bruta deixaria de funcionar |
| 2 | Banco SQLite em arquivo local | Alta (disponibilidade) | `db.ts` | Em serverless o disco é temporário: contas e dados seriam perdidos |
| 3 | Sem limite por conta no login (só por IP) | Média | `routes/auth.ts` | Credential stuffing: muitos IPs testando senhas da mesma conta |
| 4 | scrypt com N=2^15, abaixo do mínimo da OWASP (2^17) | Média | `auth/password.ts` | Senhas vazadas do banco seriam mais baratas de quebrar |
| 5 | Upload sem checagem do conteúdo real e sem limite do tamanho descompactado | Média | `routes/datasets.ts`, `analytics/spreadsheet.ts` | Arquivo disfarçado ou "zip bomb" (4 MB que viram gigabytes) derrubando a função por falta de memória |
| 6 | Sem teto de datasets, dashboards e gráficos por conta | Baixa | rotas de dados | Uma conta poderia esgotar o armazenamento do banco |
| 7 | Cabeçalhos de segurança só nas respostas da API | Baixa | `app.ts` | Na Vercel as páginas vêm da CDN e ficariam sem CSP, HSTS etc. |
| 8 | Respostas da API sem `Cache-Control: no-store` | Baixa | `app.ts` | Dados da conta poderiam ficar no cache do navegador ou de proxies |
| 9 | Cadastro com corrida entre "verificar e-mail" e "inserir" | Baixa | `routes/auth.ts` | Dois cadastros simultâneos geravam erro 500 |
| 10 | Envio multipart malformado virava erro 500 | Baixa | `errors.ts` | Erro interno exposto como falha do servidor e ruído nos logs |
| 11 | Sem forma de encerrar sessões em outros aparelhos | Baixa | auth | Quem suspeitasse de acesso indevido não conseguia expulsar o invasor |
| 12 | Cadastro sem nenhuma barreira contra robôs além do rate limit | Baixa | auth | Criação automatizada de contas |

Varredura de segredos: nenhuma senha, token ou chave foi encontrada no código nem no histórico do Git. A senha do banco só existe nas variáveis de ambiente da Vercel e no arquivo local `.env.local`, que o Git ignora.

## B. Correções realizadas

| # | Correção | Arquivos |
| --- | --- | --- |
| 1 | Contadores do rate limit no Postgres (`PgStore`), compartilhados entre instâncias; chaves gravadas como SHA-256 (sem IP ou e-mail em texto) | `middleware/rateLimit.ts`, `db.ts` |
| 2 | Migração para Postgres: Neon em produção, PGlite no desenvolvimento e nos testes; migrações com lock (`pg_advisory_xact_lock`) | `db.ts`, todas as rotas, `analytics/query.ts` |
| 3 | Limite por conta: 10 falhas em 15 min (só falhas contam) | `routes/auth.ts` |
| 4 | scrypt N=2^17, r=8, p=1; re-hash automático no login; recusa de parâmetros adulterados | `auth/password.ts` |
| 5 | Assinatura do arquivo conferida (ZIP, OLE2, XML) e tamanho descompactado lido do diretório do ZIP antes de abrir (máx. 300 MB) | `analytics/spreadsheet.ts` |
| 6 | Tetos: 50 datasets, 200 dashboards e 100 gráficos por dashboard; limites de envios (30/h) e consultas (600/10 min) por usuário | rotas, `config.ts` |
| 7 | Cabeçalhos aplicados também pela CDN da Vercel | `scripts/build-vercel.mjs` |
| 8 | `Cache-Control: no-store` em toda a API | `app.ts` |
| 9 | `INSERT … ON CONFLICT DO NOTHING` com índice único em `lower(email)` | `routes/auth.ts`, `db.ts` |
| 10 | Erros de multipart viram 400 | `errors.ts` |
| 11 | Rota `POST /auth/logout-all` e opção "Sair de todos os aparelhos" | `routes/auth.ts`, `Shell.tsx` |
| 12 | Campo-armadilha (honeypot) invisível no cadastro | `routes/auth.ts`, `Auth.tsx` |

Testes executados: 70 testes automáticos (14 novos só de segurança) rodando contra Postgres, typecheck, `npm audit` (0 vulnerabilidades), build do pacote da Vercel e teste de fumaça da função empacotada. No ar, foram checados sem criar contas: cabeçalhos, CSRF (403), rota protegida sem login (401), validação, JSON malformado e arquivo `.env` (não existe no servidor).

## C. Proteções implementadas

- **Backend/APIs:** validação com zod em todas as entradas, consultas parametrizadas, ids validados, limite de 100 KB em JSON, erros sem detalhes internos, `x-powered-by` desligado, rotas desconhecidas respondem 404.
- **Frontend:** React escapa todo texto exibido (sem `dangerouslySetInnerHTML`), CSP sem scripts de terceiros, aviso de tamanho antes do upload.
- **Banco:** Postgres gerenciado (Neon) com TLS obrigatório; credencial só em variável de ambiente; isolamento por usuário em todas as consultas.
- **Autenticação:** scrypt (OWASP), sessões opacas com expiração, cookie `__Host-` HttpOnly/Secure/SameSite=Lax, logout e logout geral, respostas iguais para e-mail inexistente e senha errada.
- **Infraestrutura:** HTTPS obrigatório (HSTS de 2 anos), CSP, `frame-ancestors 'none'`, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, COOP/CORP; função e banco em São Paulo.
- **Dependências:** `npm audit` na CI, Dependabot (alertas, correções automáticas e PRs semanais), CodeQL semanal com regras `security-extended`, varredura de segredos com bloqueio de push no GitHub.
- **Monitoramento:** logs estruturados (pino) de logins recusados, rate limit atingido, contas criadas e importações, sem senhas, cookies, tokens ou e-mails.

## D. O que depende do dono do projeto

| Item | Por quê | Como fazer |
| --- | --- | --- |
| Usuário do banco com privilégio mínimo | Hoje o app usa o papel dono (`neondb_owner`), que também pode alterar tabelas | No console do Neon (`vercel integration open neon`), criar um papel só com SELECT/INSERT/UPDATE/DELETE e trocar a `DATABASE_URL` de produção |
| Backups | O Neon tem restauração para um ponto no tempo, com janela que depende do plano | Conferir a janela no console do Neon; para cópias externas, agendar `pg_dump` |
| WAF e proteção contra robôs | A Vercel já mitiga DDoS de rede; regras próprias e desafio para robôs são configurados no painel | Vercel → projeto → Firewall: regra de rate limit para `/api/auth/*` e Bot Protection |
| MFA | O app não tem MFA; as contas que controlam o app são as mais valiosas | Ativar autenticação em dois fatores no GitHub, na Vercel e no Neon |
| Proteção da branch `main` | Exigir CI verde antes de publicar | GitHub → Settings → Branches → regra para `main` |
| Recuperação de senha | Exige um serviço de e-mail e domínio próprio | Contratar um provedor de e-mail (ex.: Resend) e implementar o fluxo com token de uso único |
| Domínio próprio | O app usa `*.vercel.app` | Comprar o domínio e apontar o DNS na Vercel |
| Alertas de disponibilidade | Avisar se o site cair | Monitor externo chamando `/api/health` a cada poucos minutos |

## E. Riscos restantes

- **DDoS de grande volume:** nenhum app está imune; a mitigação depende da Vercel e do plano contratado.
- **Custo de CPU no login:** o scrypt é caro de propósito; um ataque distribuído poderia gastar CPU. Os limites por IP e por conta reduzem, e o Firewall da Vercel completaria a proteção.
- **`style-src 'unsafe-inline'`:** necessário para os estilos inline dos gráficos em SVG. Scripts inline continuam bloqueados, então o risco é baixo.
- **Sem recuperação de senha e sem verificação de e-mail:** quem esquecer a senha perde o acesso, e um cadastro pode usar o e-mail de outra pessoa (sem acesso a nada dela).
- **Armazenamento do plano gratuito do Neon:** os tetos por conta reduzem o risco, mas muitas contas juntas podem lotar o banco.
- **Plano Hobby da Vercel:** é para uso não comercial; para um produto com clientes, migrar para o plano Pro.

## F. Classificação por área

| Área | Situação |
| --- | --- |
| Injeção (SQL, comandos, caminhos) | Protegida e testada |
| XSS e clickjacking | Protegida e testada |
| CSRF | Protegida e testada |
| SSRF e RCE | Não aplicável (o servidor não busca URLs nem executa código do usuário) |
| Autenticação e sessões | Protegida e testada |
| Força bruta e credential stuffing | Protegida e testada |
| Autorização e controle de acesso | Protegida e testada |
| Uploads | Protegida e testada |
| Cabeçalhos e HTTPS | Protegida e testada |
| Dependências e análise de código | Protegida e testada (CI, CodeQL, Dependabot) |
| Segredos | Protegida e testada (sem segredos no código; varredura ativa) |
| Banco de dados | Parcialmente protegida (falta o papel com privilégio mínimo) |
| Backups | Pendente de configuração externa |
| WAF, robôs e DDoS | Pendente de configuração externa |
| MFA e recuperação de senha | Pendente de configuração externa |
| Painel administrativo | Não aplicável (o app não tem área de administrador) |
| Monitoramento e alertas | Parcialmente protegida (logs prontos; alertas e monitor de disponibilidade pendentes) |

## Resposta a incidentes

1. **Suspeita de senha do banco vazada:** no console do Neon, gere uma nova senha para o papel; atualize `DATABASE_URL` na Vercel (Settings → Environment Variables) e faça um novo deploy.
2. **Derrubar todas as sessões:** rode `DELETE FROM sessions;` no console SQL do Neon. Todos precisarão entrar de novo.
3. **Deploy com problema:** Vercel → Deployments → escolha o anterior → **Promote to Production** (ou `vercel rollback`).
4. **Investigar:** Vercel → projeto → Logs, filtrando por `login recusado` e `rate limit atingido`.
5. **Comunicar:** se dados de usuários forem expostos, avise as pessoas afetadas com o que aconteceu, o que foi feito e o que elas devem fazer (trocar a senha).

## Manutenção contínua

- **A cada push:** a CI roda `npm audit`, typecheck, os 70 testes, os builds e o CodeQL. Não publique se algo falhar.
- **Toda semana:** revise os PRs do Dependabot (a CI precisa passar) e os alertas em Security no GitHub.
- **Todo mês:** confira os logs da Vercel, os acessos ao Neon e quem tem permissão na Vercel, no GitHub e no Neon.
- **Ao mudar código de autenticação, uploads ou consultas:** acrescente um teste em `apps/api/test/security.test.ts`.
