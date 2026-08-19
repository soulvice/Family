# ─── Build stage ──────────────────────────────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@latest --activate

# Layer-cache workspace manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile --filter @family/web...

COPY apps/web/ apps/web/

# VITE_API_URL / VITE_WS_URL default to relative paths (/graphql, ws://host/graphql)
# and work out-of-the-box behind the nginx reverse proxy. Override only when the
# API is exposed on a different origin.
ARG VITE_API_URL
ARG VITE_WS_URL

WORKDIR /app/apps/web
RUN pnpm build

# ─── Runtime stage ────────────────────────────────────────────────────────────
FROM nginx:alpine AS runtime

COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.conf.template /etc/nginx/nginx.conf.template

# Override at runtime via docker-compose environment or -e flags
ENV API_HOST=api
ENV API_PORT=6767

EXPOSE 80

# envsubst is bundled in nginx:alpine; only replaces the two explicit vars so
# nginx variables like $http_upgrade are left untouched.
CMD ["/bin/sh", "-c", \
    "envsubst '${API_HOST} ${API_PORT}' < /etc/nginx/nginx.conf.template > /etc/nginx/nginx.conf \
     && nginx -g 'daemon off;'"]
