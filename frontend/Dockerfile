# Built from the monorepo root: `docker build -f frontend/Dockerfile .`
# (docker-compose.yml already sets context: . / dockerfile: frontend/Dockerfile)
# This is an npm workspaces monorepo with a single root-level package-lock.json,
# so `npm ci` must run at the repo root, not inside frontend/.

FROM node:24-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --ignore-scripts

FROM base AS build
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SOCKET_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_SOCKET_URL=$NEXT_PUBLIC_SOCKET_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION=$NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
ENV NEXT_PUBLIC_GA_MEASUREMENT_ID=$NEXT_PUBLIC_GA_MEASUREMENT_ID
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY frontend ./frontend
RUN npm run build --workspace=frontend

FROM base AS runtime
ENV NODE_ENV=production
# Docker auto-sets HOSTNAME to the container ID, and Next's standalone
# server.js binds to process.env.HOSTNAME - without this override it only
# listens on the container's overlay IP, not on localhost/127.0.0.1, which
# breaks any healthcheck or same-container request to localhost:3000.
ENV HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/frontend/public ./frontend/public
COPY --from=build --chown=node:node /app/frontend/.next/standalone ./
COPY --from=build --chown=node:node /app/frontend/.next/static ./frontend/.next/static

# node:*-alpine ships a built-in unprivileged `node` user - running as root
# in the container is unnecessary and turns any future RCE-class dependency
# CVE into a root compromise of the container.
USER node

WORKDIR /app/frontend
EXPOSE 3000
CMD ["node", "server.js"]
