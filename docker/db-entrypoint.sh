#!/bin/sh
# Runs as uid 1000. The compose init service chowns the data volume first.
set -e
if [ ! -w /data ]; then
  echo "recipes-db: /data is not writable by uid $(id -u). Start recipes-db-init once so it can chown -R the volume to 1000:1000." >&2
  exit 1
fi
if [ -e /data/recipes.sqlite ] && [ ! -w /data/recipes.sqlite ]; then
  echo "recipes-db: /data/recipes.sqlite is not writable by uid $(id -u)." >&2
  echo "recipes-db-init must chown -R the volume so an existing database and its -wal/-shm files are writable." >&2
  exit 1
fi
exec node persist.mjs
