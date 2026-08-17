# ---------- Stage 1: build the React frontend ----------
FROM node:22-alpine AS web-build
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---------- Stage 2: build the TypeScript server ----------
FROM node:22-alpine AS server-build
WORKDIR /build/server
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/ ./
RUN npm run build && npm prune --omit=dev

# ---------- Stage 3: runtime ----------
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY --from=server-build /build/server/node_modules ./node_modules
COPY --from=server-build /build/server/dist ./dist
COPY --from=server-build /build/server/package.json ./package.json
COPY --from=web-build /build/web/dist ./public

# Vector index snapshots live here; mount a volume to persist them.
ENV DATA_DIR=/app/data
VOLUME ["/app/data"]

EXPOSE 3001
USER node
CMD ["node", "dist/index.js"]
