# syntax=docker/dockerfile:1
FROM node:22.22.3-alpine3.23@sha256:968df39aedcea65eeb078fb336ed7191baf48f972b4479711397108be0966920 AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit

FROM dependencies AS build
COPY src ./src
COPY tsconfig.json ./
RUN npm run build && npm prune --omit=dev --no-audit

FROM alpine:3.23.5@sha256:fd791d74b68913cbb027c6546007b3f0d3bc45125f797758156952bc2d6daf40
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates libstdc++     && addgroup -S -g 1000 app && adduser -S -D -H -u 1000 -G app app
COPY --from=build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --chown=app:app scripts ./scripts
COPY --chown=app:app package.json ./
USER app
ENV NODE_ENV=production
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=4s --start-period=30s CMD node -e "fetch(process.env.IS_WORKER==='true'?'http://127.0.0.1:3001/health':'http://127.0.0.1:3000/v1/health',{signal:AbortSignal.timeout(3000)}).then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>process.exitCode=1)"
CMD ["node", "dist/main.js"]
