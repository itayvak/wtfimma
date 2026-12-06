# Production image. Set DATABASE_URL when running it; the app creates its
# tables on first start.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# Standalone output leaves out public/ (favicon etc.)
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000

LABEL org.opencontainers.image.title="wtfimma" \
      org.opencontainers.image.description="A simple and pretty expense tracking app." \
      org.opencontainers.image.vendor="itayvak" \
      org.opencontainers.image.source="https://github.com/itayvak/wtfimma"

CMD ["node", "server.js"]
