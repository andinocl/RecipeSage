# Best-effort reconstruction of the julianpoy/recipesage-selfhost:static-vX image.
#
# As with selfhost-api.Dockerfile, the official build pipeline for this image
# is private and not present in either repo, so this is a standalone
# reconstruction: build the Angular/Ionic frontend with the repo's own nx
# target, then serve the static output with nginx + SPA fallback routing
# (Angular's router needs unknown paths like /recipe/:id to resolve to
# index.html rather than 404ing on a hard refresh).
#
# Validated in-session: `nx run frontend:build:selfhost` produces a working
# selfhost bundle at packages/frontend/www (service worker included). This is
# the target that bakes in IS_SELFHOST and derives the API base URL from
# window.location at runtime (see environment.selfhost.ts) rather than a
# build-time API URL, so no build ARG is needed for that.

FROM node:24.13-alpine AS build

WORKDIR /app

RUN corepack enable

COPY .npmrc .npmrc
COPY pnpm-lock.yaml pnpm-lock.yaml
COPY package.json package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

COPY .prettierignore .prettierignore
COPY .prettierrc.json .prettierrc.json
COPY .nvmrc .nvmrc
COPY tsconfig.base.json tsconfig.base.json
COPY nx.json nx.json
COPY .nxignore .nxignore
COPY prisma.config.ts prisma.config.ts
COPY packages packages

ENV NX_SKIP_NX_CACHE=true
ENV NX_NO_CLOUD=true

# The frontend transitively imports types from @recipesage/prisma; without
# this, its generated client directory doesn't exist and the build fails
# with "has no exported member" TS errors (found the hard way in CI, since
# a local checkout that had already run this once masked the gap).
RUN pnpm exec prisma generate

RUN pnpm exec nx run frontend:build:selfhost

FROM nginx:alpine

COPY --from=build /app/packages/frontend/www /usr/share/nginx/html
COPY docker/selfhost-static.nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
