FROM node:22-alpine AS builder

WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci

COPY . .
# Build-time placeholders satisfy medusa-config.ts startup checks without baking real secrets into the image
RUN DATABASE_URL="postgres://build:build@127.0.0.1:5432/build" \
    JWT_SECRET="build-placeholder-jwt-secret" \
    COOKIE_SECRET="build-placeholder-cookie-secret" \
    STORE_CORS="http://localhost:8000" \
    ADMIN_CORS="http://localhost:9000" \
    AUTH_CORS="http://localhost:9000,http://localhost:8000" \
    npm run build

FROM node:22-alpine AS runner

ENV NODE_ENV=production
WORKDIR /app

COPY --from=builder /app/package.json /app/package-lock.json /app/.npmrc ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/src ./src
COPY --from=builder /app/tools ./tools
COPY --from=builder /app/medusa-config.ts ./medusa-config.ts
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/.medusa ./.medusa

WORKDIR /app/.medusa/server
EXPOSE 9000

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD wget -qO- http://127.0.0.1:9000/health || exit 1

CMD ["npx", "medusa", "start"]
