FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
RUN npm ci && npm run build

FROM nginxinc/nginx-unprivileged:1.26.3-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html app.css sw.js manifest.webmanifest icon-192.png icon-512.png /usr/share/nginx/html/app/
COPY --from=build /src/app.js /usr/share/nginx/html/app/app.js
COPY sw.js /usr/share/nginx/html/sw.js
