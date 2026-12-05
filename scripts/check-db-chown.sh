#!/bin/sh
# Show that chown without -R leaves an existing database root-owned, and that
# chown -R 1000:1000 makes recipes.sqlite plus -wal/-shm owned by uid 1000.
# Also require both compose files to use the recursive command.
set -eu

root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
fail=0
for file in docker-compose.yml deploy/oracle/docker-compose.yml; do
  if ! grep -q 'chown -R 1000:1000 /data' "$root/$file"; then
    echo "missing recursive chown in $file" >&2
    fail=1
  fi
  if grep -E 'chown[[:space:]]+1000:1000' "$root/$file" | grep -v 'chown -R' | grep -q .; then
    echo "non-recursive chown still present in $file" >&2
    fail=1
  fi
done

# shellcheck disable=SC2016
simulate='
  set -eu
  data=$(mktemp -d)
  trap "rm -rf \"$data\"" EXIT
  touch "$data/recipes.sqlite" "$data/recipes.sqlite-wal" "$data/recipes.sqlite-shm"
  chown 1000:1000 "$data"
  test "$(stat -c %u "$data/recipes.sqlite")" = 0
  test "$(stat -c %u "$data/recipes.sqlite-wal")" = 0
  test "$(stat -c %u "$data/recipes.sqlite-shm")" = 0
  chown -R 1000:1000 "$data"
  test "$(stat -c %u "$data")" = 1000
  test "$(stat -c %u "$data/recipes.sqlite")" = 1000
  test "$(stat -c %u "$data/recipes.sqlite-wal")" = 1000
  test "$(stat -c %u "$data/recipes.sqlite-shm")" = 1000
'

ran=0
if unshare --user --map-auto --map-root-user true 2>/dev/null; then
  if unshare --user --map-auto --map-root-user sh -c '
    set -eu
    data=$(mktemp -d)
    touch "$data/f"
    chown 1000:1000 "$data/f"
    rm -rf "$data"
  ' 2>/dev/null; then
    unshare --user --map-auto --map-root-user sh -c "$simulate"
    ran=1
  fi
fi

if [ "$ran" = 0 ]; then
  if ! command -v fakeroot >/dev/null 2>&1; then
    echo "cannot chown inside a user namespace, and fakeroot is not installed" >&2
    exit 1
  fi
  fakeroot sh -c "$simulate"
fi

test "$fail" = 0
echo "db chown check ok"
