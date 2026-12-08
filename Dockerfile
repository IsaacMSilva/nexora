# syntax=docker/dockerfile:1

# ---- 1. Build do front-end ----
FROM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts
COPY apps/web apps/web
RUN npm run build -w apps/web

# ---- 2. Dependências de produção da API ----
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --ignore-scripts -w apps/api

# ---- 3. Imagem final: só a API, as dependências e o front compilado ----
# Sem DATABASE_URL os dados ficam no PGlite em /data/pg. Para usar um Postgres externo, defina DATABASE_URL.
FROM node:24-alpine
ENV NODE_ENV=production \
    PORT=3333 \
    DATABASE_PATH=/data/pg \
    WEB_DIST=/app/web
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY apps/api/package.json ./
COPY apps/api/src ./src
COPY --from=web /app/apps/web/dist ./web
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3333
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3333/api/health || exit 1
CMD ["node", "src/server.ts"]
