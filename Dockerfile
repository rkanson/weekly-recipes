FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
RUN npm ci && npm run build

FROM node:22-alpine AS persist
WORKDIR /app
RUN mkdir -p /data && chown node:node /data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/auth.mjs server/db.mjs server/limit.mjs server/menu.mjs server/mcp.mjs server/persist.mjs server/push.mjs ./
COPY docker/db-entrypoint.sh /entrypoint.sh
RUN chmod 755 /entrypoint.sh && chown node:node /entrypoint.sh
ENV NODE_ENV=production
ENV DATA_PATH=/data/recipes.sqlite
ENV PORT=8081
ENV HOST=0.0.0.0
EXPOSE 8081
USER node
ENTRYPOINT ["/entrypoint.sh"]

# One Fly machine: nginx on 8080 and recipes-db on 127.0.0.1:8081.
# A Fly volume cannot be mounted into two Machines, so the processes share /data.
# This stage is not the published viewer image. fly.toml sets build-target = "fly".
FROM node:22-alpine AS fly
WORKDIR /app
RUN apk add --no-cache nginx su-exec \
  && mkdir -p /data/recipes /tmp/nginx /usr/share/nginx/html/app /var/log/nginx \
  && chown -R node:node /data /tmp/nginx /var/log/nginx
COPY --from=persist /app /app
COPY --from=build /src/app.js /usr/share/nginx/html/app/app.js
COPY index.html app.css sw.js manifest.webmanifest wake.mp4 icon-192.png icon-512.png /usr/share/nginx/html/app/
COPY sw.js /usr/share/nginx/html/sw.js
COPY docker/nginx.main.conf /etc/nginx/nginx.conf
COPY docker/nginx.fly.conf /opt/recipes-nginx/fly.conf.template
COPY docker/render-nginx.sh /opt/recipes-nginx/render-nginx.sh
COPY docker/fly-entrypoint.sh /entrypoint.sh
RUN chmod 755 /entrypoint.sh /opt/recipes-nginx/render-nginx.sh \
    && mkdir -p /etc/nginx/conf.d
ENV NODE_ENV=production
ENV DATA_PATH=/data/recipes.sqlite
ENV RECIPES_ROOT=/data/recipes
ENV PORT=8081
ENV HOST=127.0.0.1
EXPOSE 8080
ENTRYPOINT ["/entrypoint.sh"]

# Published as ghcr.io/rkanson/weekly-recipes:latest. Last stage, so `docker build`
# without --target produces the viewer. The database image is target `persist`.
FROM nginxinc/nginx-unprivileged:1.26.3-alpine AS viewer

COPY docker/nginx.conf /opt/recipes-nginx/default.conf.template
COPY docker/render-nginx.sh /opt/recipes-nginx/render-nginx.sh
COPY docker/viewer-entrypoint.sh /entrypoint.sh
USER root
RUN chmod 755 /entrypoint.sh /opt/recipes-nginx/render-nginx.sh \
    && chown -R nginx:nginx /opt/recipes-nginx
USER nginx
ENTRYPOINT ["/entrypoint.sh"]
COPY index.html app.css sw.js manifest.webmanifest wake.mp4 icon-192.png icon-512.png /usr/share/nginx/html/app/
COPY --from=build /src/app.js /usr/share/nginx/html/app/app.js
COPY sw.js /usr/share/nginx/html/sw.js
