# syntax=docker/dockerfile:1
FROM node:24.22.3-alpine3.23@sha256:3946fb783fdce8a2812136ea694bc95c698c4f4096f3fd18568dc27a8ac389dc AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit

FROM dependencies AS build
COPY src ./src
COPY tsconfig.json ./
RUN npm run build && npm prune --omit=dev --no-audit

FROM alpine:3.23.5@sha256:fd791d74b68913cbb027c6546007b3f0d3bc45125f797758156952bc2d6daf40
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates libstdc++ \
    && addgroup -S -g 1000 app && adduser -S -D -H -u 1000 -G app app
COPY --from=build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --chown=app:app scripts ./scripts
COPY --chown=app:app package.json ./
USER app
ENV NODE_ENV=production
EXPOSE 3000 3001
HEALTHCHECK --interval=15s --timeout=4s --start-period=30s --retries=3 CMD node -e "const worker=process.env.IS_WORKER==='true';const port=worker?3001:(process.env.PORT||3000);const path=worker?'/health/ready':'/v1/health/ready';fetch('http://127.0.0.1:'+port+path,{signal:AbortSignal.timeout(3000)}).then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>process.exitCode=1)"
CMD ["node", "dist/main.js"]
