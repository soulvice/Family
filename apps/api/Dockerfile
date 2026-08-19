# ─── Build stage ──────────────────────────────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@latest --activate

# Layer-cache workspace manifests before copying source
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/db/package.json packages/db/
COPY packages/db/tsconfig.json packages/db/
COPY apps/api/package.json apps/api/
COPY apps/api/tsconfig.json apps/api/

RUN pnpm install --frozen-lockfile

# Source code
COPY packages/db/src packages/db/src
COPY apps/api/src apps/api/src

# Build db first (API imports it as @family/db)
RUN pnpm --filter @family/db build
# tsc doesn't copy non-TS assets; schema.sql must be beside the compiled JS at runtime
RUN cp packages/db/src/schema.sql packages/db/dist/schema.sql

# Build API
RUN pnpm --filter @family/api build

# Create a self-contained production deployment (flattened node_modules)
# pnpm deploy copies workspace deps (including packages/db/dist/) into node_modules/@family/db
RUN pnpm --filter @family/api deploy --prod /deploy

# ─── Runtime stage ────────────────────────────────────────────────────────────
FROM node:22-alpine AS runtime
WORKDIR /app

# node_modules from the self-contained deploy (includes @family/db compiled)
COPY --from=builder /deploy/node_modules ./node_modules

# Compiled API output
COPY --from=builder /app/apps/api/dist ./dist

ENV NODE_ENV=production
ENV PORT=6767

EXPOSE 6767

HEALTHCHECK --interval=30s --timeout=10s --retries=3 \
    CMD wget -qO- http://localhost:${PORT}/health || exit 1

CMD ["node", "dist/index.js"]
