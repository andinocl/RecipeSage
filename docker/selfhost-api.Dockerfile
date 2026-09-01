# Best-effort reconstruction of the julianpoy/recipesage-selfhost:api-vX image.
#
# The "official" selfhost image build pipeline is private (not present in
# either the RecipeSage or RecipeSage-selfhost repos), so this is not
# guaranteed to exactly match it. It's built by taking the same steps as the
# root ./Dockerfile (which the repo already uses for local dev, and whose ENV
# defaults line up with what RecipeSage-selfhost's docker-compose.yml
# expects: EXPRESS_VIEWS_PATH, FRONTEND_I18N_PATH, JOB_QUEUE_WORKER_PATH) and
# adding the nx build step needed to produce the dist/apps/*/*.cjs bundles
# that scripts/selfhost-startup.sh runs.
#
# Validated in-session: `nx run-many --target=build --projects=backend,cli,queue-worker`
# produces working dist/apps/{backend,cli,queue-worker} output from a clean checkout.
# Built by .github/workflows/build-food-dev-images.yml on GitHub's runners
# rather than locally, so this doesn't need to run on a memory-constrained host.

FROM node:24.13-alpine

WORKDIR /app

# prisma
RUN apk add --no-cache openssl

# mdbtools
RUN apk add --no-cache mdbtools mdbtools-utils

# pdftotext
RUN apk add --no-cache poppler-utils

# pandoc (rtf/odt/docx text extraction)
RUN apk add --no-cache pandoc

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
COPY scripts scripts
COPY fonts fonts

# Prisma must be regenerated since schema is not present during install stage
RUN pnpm exec prisma generate

ARG VERSION
ENV VERSION=$VERSION
ENV NX_SKIP_NX_CACHE=true
ENV NX_NO_CLOUD=true
ENV FONTS_PATH=/app/fonts
ENV EXPRESS_VIEWS_PATH=/app/dist/apps/backend/views
ENV FRONTEND_I18N_PATH=/app/packages/frontend/src/assets/i18n
ENV JOB_QUEUE_WORKER_PATH=/app/dist/apps/queue-worker/worker.cjs

RUN pnpm exec nx run-many --target=build --projects=backend,cli,queue-worker --configuration=production

RUN chmod +x scripts/selfhost-startup.sh

CMD ["./scripts/selfhost-startup.sh"]
