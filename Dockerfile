# syntax=docker/dockerfile:1

# ── Build ────────────────────────────────────────────────────────────────────
FROM node:26-slim AS build

WORKDIR /build

# Install dependencies first so this layer is cached between source changes.
# The postinstall script runs `prisma generate`, which needs the schema and
# Prisma config.
COPY package.json package-lock.json .npmrc prisma.config.ts ./
COPY prisma prisma
RUN npm ci

COPY tsconfig.json vite.config.ts ./
COPY app app
RUN npm run build

# ── Runtime ──────────────────────────────────────────────────────────────────
# Nitro bundles the server and its dependencies into .output/, so the runtime
# image needs neither node_modules nor the sources.
FROM node:26-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY --from=build --chown=node:node /build/.output .output

USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
