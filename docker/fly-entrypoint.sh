#!/bin/sh
# One machine runs nginx and recipes-db. The volume is root-owned until this
# entrypoint chowns it and drops to uid 1000. recipes-db binds to loopback.
set -eu
mkdir -p /data/recipes /tmp/nginx/client /tmp/nginx/proxy /tmp/nginx/fastcgi /tmp/nginx/uwsgi /tmp/nginx/scgi /var/log/nginx /etc/nginx/conf.d
if [ "$(id -u)" = "0" ]; then
  chown -R node:node /data /tmp/nginx /var/log/nginx
  . /opt/recipes-nginx/render-nginx.sh
  render_nginx /opt/recipes-nginx/fly.conf.template /etc/nginx/conf.d/default.conf Fly-Client-IP
  export TRUST_PROXY_HEADER="${TRUST_PROXY_HEADER:-fly-client-ip}"
  exec su-exec node "$0" "$@"
fi
cd /app
node persist.mjs &
pid=$!
trap 'kill -TERM "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' TERM INT
nginx -g 'daemon off;' &
npid=$!
wait "$npid"
status=$?
kill -TERM "$pid" 2>/dev/null || true
wait "$pid" 2>/dev/null || true
exit "$status"
