#!/bin/sh
# Render CSP and trusted-proxy lines, then start the unprivileged nginx image.
set -eu
. /opt/recipes-nginx/render-nginx.sh
render_nginx /opt/recipes-nginx/default.conf.template /etc/nginx/conf.d/default.conf CF-Connecting-IP
exec /docker-entrypoint.sh nginx -g 'daemon off;'
