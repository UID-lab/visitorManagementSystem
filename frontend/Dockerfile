FROM node:20-alpine AS build
WORKDIR /app
COPY . .
RUN npm ci && npm run build && chmod -R a+rX dist && npm cache clean --force

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
HEALTHCHECK CMD wget -Y off -qO- http://127.0.0.1/ || exit 1
