FROM nginxinc/nginx-unprivileged:1.26.3-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html app.js app.css sw.js manifest.webmanifest icon-192.png icon-512.png /usr/share/nginx/html/app/

RUN mkdir -p /recipes && chown nginx:nginx /recipes
