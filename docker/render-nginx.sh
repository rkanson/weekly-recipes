# Shared by the viewer and Fly entrypoints. Sourced, not executed.
# Renders one nginx site from a template and appends trusted-proxy CIDRs.

render_nginx() {
  template=$1
  dest=$2
  real_ip_header=$3

  FRAME_ANCESTORS=${FRAME_ANCESTORS:-'self'}
  # .env parsers often strip the quotes around self. CSP requires them.
  quoted=""
  for token in $FRAME_ANCESTORS; do
    if [ "$token" = "self" ]; then
      token="'self'"
    fi
    if [ -n "$quoted" ]; then
      quoted="$quoted $token"
    else
      quoted=$token
    fi
  done
  FRAME_ANCESTORS=$quoted
  if ! printf '%s' "$FRAME_ANCESTORS" | grep -Eq "^('self'|https?://[A-Za-z0-9._:-]+|[A-Za-z0-9._:-]+)( ('self'|https?://[A-Za-z0-9._:-]+|[A-Za-z0-9._:-]+))*$"; then
    echo "FRAME_ANCESTORS rejected; using 'self'" >&2
    FRAME_ANCESTORS="'self'"
  fi

  proxies=""
  for cidr in $TRUSTED_PROXY_CIDRS; do
    case $cidr in
      */*) ;;
      *)
        echo "TRUSTED_PROXY_CIDRS entry rejected" >&2
        continue
        ;;
    esac
    case $cidr in
      *[!0-9A-Fa-f:./]*)
        echo "TRUSTED_PROXY_CIDRS entry rejected" >&2
        continue
        ;;
    esac
    proxies="${proxies}set_real_ip_from ${cidr};
"
  done

  awk \
    -v ancestors="$FRAME_ANCESTORS" \
    -v header="$real_ip_header" \
    -v proxies="$proxies" '
      {
        gsub(/\$\{FRAME_ANCESTORS\}/, ancestors)
        gsub(/\$\{REAL_IP_HEADER\}/, header)
        if ($0 == "# TRUSTED_PROXIES") {
          printf "%s", proxies
        } else {
          print
        }
      }
    ' "$template" > "$dest"
}
