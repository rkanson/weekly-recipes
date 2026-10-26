# Weekly Recipes viewer

Static recipe card viewer served by nginx. Week folders and images are read from a host directory via JSON autoindex; the web app ships inside the container image.

## Run on a NAS (Docker)

1. Publish a release (tag `v*`, e.g. `v1.0.0`) or use `ghcr.io/rkanson/recipes-viewer:latest` after the first release build.
2. Make the package public once (GitHub → Packages → recipes-viewer → Package settings), or log in to `ghcr.io` on the NAS.
3. Use the included [`docker-compose.yml`](docker-compose.yml). The only required mount is your recipe tree:

   ```yaml
   volumes:
     - /path/to/Recipes:/recipes:ro
   ```

   Do **not** mount over `/usr/share/nginx/html`; the SPA lives in the image under `/usr/share/nginx/html/app/`.

4. Open `http://<host>:8095/app` (port is configurable).

### Upgrades

Pull a new tag or `latest`, then recreate the container. Recipe files on disk are unchanged.

### Custom nginx

To change CSP / `frame-ancestors` or other headers, mount your own config:

```yaml
volumes:
  - /path/to/nginx.conf:/etc/nginx/conf.d/default.conf:ro
```

Start from [`docker/nginx.conf`](docker/nginx.conf) (recipe root is `/recipes`, not `/usr/share/nginx/html`). Include `sw.js` in the app static-file location if you serve a custom config.

## Development

The app files in the repo root are copied into the image at build time. After editing them, cut a new release tag to rebuild.

## Releases

Pushing a tag matching `v*` builds a multi-arch image (`linux/amd64`, `linux/arm64`) to `ghcr.io/rkanson/recipes-viewer` and creates a GitHub Release with `docker-compose.yml` attached.
