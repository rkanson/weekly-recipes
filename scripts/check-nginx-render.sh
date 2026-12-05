#!/bin/sh
# Render both nginx templates and check them with nginx -t.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
. "$root/docker/render-nginx.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

render_one() {
  template=$1
  header=$2
  ancestors=$3
  cidrs=$4
  out=$5
  FRAME_ANCESTORS=$ancestors TRUSTED_PROXY_CIDRS=$cidrs \
    render_nginx "$template" "$out" "$header"
}

render_one "$root/docker/nginx.conf" CF-Connecting-IP "'self'" "192.0.2.0/24" "$work/nas.conf"
render_one "$root/docker/nginx.fly.conf" Fly-Client-IP "'self' https://home.example.com" "" "$work/fly.conf"
FRAME_ANCESTORS='self' TRUSTED_PROXY_CIDRS='' \
  render_nginx "$root/docker/nginx.conf" "$work/bare.conf" CF-Connecting-IP
grep -q "frame-ancestors 'self'" "$work/bare.conf"
FRAME_ANCESTORS='bad value; include' TRUSTED_PROXY_CIDRS='not-a-cidr' \
  render_nginx "$root/docker/nginx.conf" "$work/fallback.conf" CF-Connecting-IP

grep -q "frame-ancestors 'self'" "$work/nas.conf"
grep -q 'set_real_ip_from 192.0.2.0/24;' "$work/nas.conf"
grep -q 'real_ip_header CF-Connecting-IP;' "$work/nas.conf"
grep -q 'proxy_set_header CF-Connecting-IP $remote_addr;' "$work/nas.conf"
grep -q "frame-ancestors 'self' https://home.example.com" "$work/fly.conf"
grep -q 'real_ip_header Fly-Client-IP;' "$work/fly.conf"
grep -q 'set_real_ip_from fdaa::/16;' "$work/fly.conf"
grep -q 'proxy_set_header Fly-Client-IP $remote_addr;' "$work/fly.conf"
grep -q "frame-ancestors 'self'" "$work/fallback.conf"
if grep -q '\${FRAME_ANCESTORS}' "$work/nas.conf" "$work/fly.conf" "$work/fallback.conf"; then
  echo "unsubstituted FRAME_ANCESTORS" >&2
  exit 1
fi
if grep -q 'not-a-cidr' "$work/fallback.conf"; then
  echo "rejected CIDR was written" >&2
  exit 1
fi

check_nginx() {
  site=$1
  conf=$work/nginx.conf
  cat > "$conf" <<EOF
worker_processes 1;
error_log $work/error.log notice;
pid $work/nginx.pid;
events { worker_connections 64; }
http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    client_body_temp_path $work/client;
    proxy_temp_path $work/proxy;
    fastcgi_temp_path $work/fastcgi;
    uwsgi_temp_path $work/uwsgi;
    scgi_temp_path $work/scgi;
    include $site;
}
EOF
  mkdir -p "$work/client" "$work/proxy" "$work/fastcgi" "$work/uwsgi" "$work/scgi"
  nginx -t -c "$conf" 2>"$work/nginx.err" || true
  if ! grep -q 'syntax is ok' "$work/nginx.err"; then
    cat "$work/nginx.err" >&2
    exit 1
  fi
}

check_nginx "$work/nas.conf"
check_nginx "$work/fly.conf"
check_nginx "$work/fallback.conf"
echo "nginx render check ok"
