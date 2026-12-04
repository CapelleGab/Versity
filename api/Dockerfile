FROM node:24-alpine AS builder

WORKDIR /app
COPY api/package.json api/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY api/tsconfig.json ./
COPY api/src ./src

RUN pnpm build

FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package.json /app/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --prod --frozen-lockfile
COPY --from=builder /app/dist ./dist

EXPOSE 8080
CMD ["node", "dist/server.js"]
