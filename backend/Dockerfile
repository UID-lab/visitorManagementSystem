# syntax=docker/dockerfile:1
FROM node:22.22.3-alpine3.23@sha256:968df39aedcea65eeb078fb336ed7191baf48f972b4479711397108be0966920 AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit

FROM dependencies AS build
COPY src ./src
COPY tsconfig.json ./
RUN npm run build && npm prune --omit=dev --no-audit

FROM node:22.22.3-alpine3.23@sha256:968df39aedcea65eeb078fb336ed7191baf48f972b4479711397108be0966920
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node package.json ./
USER node
ENV NODE_ENV=production
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=4s --start-period=30s CMD node -e "fetch(process.env.IS_WORKER==='true'?'http://127.0.0.1:3001/health':'http://127.0.0.1:3000/v1/health',{signal:AbortSignal.timeout(3000)}).then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>process.exitCode=1)"
CMD ["node", "dist/main.js"]
