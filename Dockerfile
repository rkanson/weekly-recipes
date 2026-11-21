FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
RUN npm ci && npm run build

FROM node:22-alpine AS persist
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server/db.mjs server/menu.mjs server/mcp.mjs server/persist.mjs server/push.mjs ./
ENV DATA_PATH=/data/recipes.sqlite
ENV PORT=8081
ENV HOST=0.0.0.0
EXPOSE 8081
CMD ["node", "persist.mjs"]

FROM nginxinc/nginx-unprivileged:1.26.3-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html app.css sw.js manifest.webmanifest wake.mp4 icon-192.png icon-512.png /usr/share/nginx/html/app/
COPY --from=build /src/app.js /usr/share/nginx/html/app/app.js
COPY sw.js /usr/share/nginx/html/sw.js
