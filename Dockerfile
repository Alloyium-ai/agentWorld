# Use Docker's bundled BuildKit frontend without pulling a floating syntax image.
ARG NODE_BASE=node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
FROM ${NODE_BASE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -r /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi && \
    npm ci --ignore-scripts --no-audit --no-fund
COPY src/ ./src/
COPY scripts/build.ts scripts/prop.ts ./scripts/
RUN npm run build && npm prune --offline --omit=dev --ignore-scripts --no-audit --no-fund

FROM ${NODE_BASE}
ARG REVISION=local
LABEL org.opencontainers.image.source="https://github.com/Alloyium-ai/agentWorld" \
      org.opencontainers.image.revision="${REVISION}"
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --chmod=644 LICENSE package.json ./
COPY protocol/v1/input.schema.json protocol/v1/input-1.2.schema.json ./protocol/v1/
COPY public/ ./public/
COPY src/ ./src/
RUN chmod -R a+rX public src protocol && mkdir .runtime /data && chown node:node .runtime /data
USER node
EXPOSE 3000
CMD ["node", "src/server/start.ts"]
