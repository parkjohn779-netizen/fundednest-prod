# Built from the monorepo root: `docker build -f backend/Dockerfile .`
# (docker-compose.yml already sets context: . / dockerfile: backend/Dockerfile)
# This is an npm workspaces monorepo with a single root-level package-lock.json,
# so `npm ci` must run at the repo root, not inside backend/.

FROM node:24-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --ignore-scripts

# Runtime dependencies only, for this workspace only.
FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --omit=dev --workspace=backend --ignore-scripts

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY backend ./backend
RUN npm run build --workspace=backend

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/backend/dist ./backend/dist
COPY --chown=node:node backend/package.json ./backend/package.json

# node:*-alpine ships a built-in unprivileged `node` user - running as root
# in the container is unnecessary and turns any future RCE-class dependency
# CVE into a root compromise of the container.
USER node

WORKDIR /app/backend
EXPOSE 4000
CMD ["node", "dist/server.js"]
