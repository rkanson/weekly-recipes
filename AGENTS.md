# AGENTS.md

This file is for an agent setting up or hosting [recipes-viewer](README.md) from the repo alone. The app is a recipe-card PWA. Read-only viewing is public. Bot writes that can replace a menu or send Web Push require `API_TOKEN`.

Examples use `recipes.example.com`. The published images are `ghcr.io/rkanson/weekly-recipes:latest` and `:db`. Host paths and tunnel labels come from `.env`, not from the compose file.

## Architecture

Two processes:

| Piece | What it is | Listens |
| --- | --- | --- |
| `recipes-viewer` | nginx serving the PWA and the read-only Recipes mirror. Proxies `/api/` to recipes-db. | 8080 in the container. Compose publishes host `8095`. |
| `recipes-db` | Node (`server/persist.mjs`) on SQLite. Cooked marks, preview menus, push subscriptions, and Web Push sends. | 8081. Compose does **not** publish it. On Fly it binds `127.0.0.1`. |

The viewer image's nginx config resolves the hostname `recipes-db`. Keep that service name. The database image is the Docker target `persist` (`ghcr.io/rkanson/weekly-recipes:db`). The viewer image is the Docker target `viewer`, which is also the last stage (`ghcr.io/rkanson/weekly-recipes:latest`). `RECIPES_VIEWER_IMAGE` and `RECIPES_DB_IMAGE` override those names.

The browser never talks to recipes-db directly. Phones use same-origin `/api/...`. A menu bot calls the public origin, and nginx forwards the `Authorization` header.

Release tags (`v*`) build both images in [`.github/workflows/release.yml`](.github/workflows/release.yml). If that workflow did not run, dispatch **Autotag** once on `main`. Never dispatch **Release** with an old tag (`v1.0.0` through `v1.5.5`); that checks out the tag you type and moves the floating image tags. Local development does not need Docker: `npm test` builds `app.js` and runs the Node tests plus Playwright against `tests/fixture-server.mjs`.

## Environment variables

Set these on **recipes-db** only. Names and meaning:

| Name | Required | Meaning |
| --- | --- | --- |
| `API_TOKEN` | Yes for bot writes | Shared bearer secret. At least 16 characters. If unset or shorter, `PUT`/`POST /api/menu`, `POST /api/mcp`, and `POST /api/push/diag` return 401. Generate with `openssl rand -base64 32`. |
| `VAPID_PUBLIC_KEY` | For push | Public key the page reads from `GET /api/push/vapid`. |
| `VAPID_PRIVATE_KEY` | For push | Private key. Stays on recipes-db. Never put it in the PWA, a git file, or a log. |
| `VAPID_SUBJECT` | For push | `mailto:` or `https:` URL. Apple and Google require one. Example: `mailto:you@example.com`. |
| `DATA_PATH` | No | SQLite file. Default `/data/recipes.sqlite`. |
| `PORT` | No | Default `8081`. |
| `HOST` | No | Default `0.0.0.0` so the other container can connect. The Fly image sets `127.0.0.1`. |
| `RECIPES_ROOT` | For folder announcements | Read-only mirror of the Recipes folder. A new week directory that contains a recipe image is announced once. |
| `MENU_POLL_MS` | No | How often the folder is scanned. Default `60000`. Values under `1000` are ignored. |
| `PUSH_DIAG` | No | Set to `1` only while debugging. `POST /api/push/diag` is 404 until then, and still requires `API_TOKEN`. |
| `TRUST_PROXY_HEADER` | No | `cf-connecting-ip`, `fly-client-ip`, or `none`. Anything else is `none`. The compose file sets `cf-connecting-ip` because nginx writes that header from the address `real_ip` accepted. `fly.toml` sets `fly-client-ip`. `none` uses the TCP socket, so a published port cannot spoof a forwarding header. |
| `PUBLIC_ORIGIN` | No | When set (for example `https://recipes.example.com`), household writes must send that exact `Origin`, or a `Referer` whose origin is that value. `Sec-Fetch-Site` must be `same-origin` when the browser sends it. Leave unset to match `Origin` against `Host`, which is what a LAN port needs. |
| `NODE_ENV` | No | The images set `production`. |

Set these for the viewer container (nginx), not recipes-db:

| Name | Required | Meaning |
| --- | --- | --- |
| `FRAME_ANCESTORS` | No | Space-separated CSP `frame-ancestors` sources. Default `'self'`. Set this to the origins that embed the page, and keep `'self'` in the list. |
| `TRUSTED_PROXY_CIDRS` | For a tunnel | Space-separated CIDRs. nginx trusts `CF-Connecting-IP` (or `Fly-Client-IP` on Fly) only from loopback and these CIDRs. On the existing Docker host, set the docker network CIDR the tunnel connector uses. |

Set these in `.env` next to `docker-compose.yml`. Compose refuses to start when a required name is empty:

| Name | Required | Meaning |
| --- | --- | --- |
| `RECIPES_PATH` | Yes | Host directory of week folders, mounted read-only at `/recipes`. |
| `PUBLIC_HOSTNAME` | Yes | Hostname the DockFlare label publishes. |
| `TUNNEL_UPSTREAM` | Yes | URL the tunnel uses to reach the published viewer port. |
| `RECIPES_VIEWER_IMAGE` | No | Default `ghcr.io/rkanson/weekly-recipes:latest`. |
| `RECIPES_DB_IMAGE` | No | Default `ghcr.io/rkanson/weekly-recipes:db`. |

Empty VAPID keys leave push off. Cooked marks still work.

Generate a VAPID pair from this repo (the script prints the values; do not commit them):

```bash
npm ci
npm run vapid
```

Or without the repo:

```bash
docker run --rm node:22-alpine npx --yes web-push@3.6.7 generate-vapid-keys --json
```

Copy names from [`.env.example`](.env.example) into `.env` next to the compose file. `.env` is gitignored. `.env.example` has empty values only.

## Data the viewer expects

The Recipes mirror is a directory of week folders. nginx serves it read-only from `/recipes` (Fly uses `/data/recipes` on the same volume as the database).

```
Recipes/
  2026-11-09 (Nov 9-15)/
    B1 - Berry Yogurt Bowls.png
    L1 - Hummus Veggie Plates.png
    Mon - Turkey Tacos.png
    Bonus - Peanut Butter Cookies.png
  Photos/
    something.png
```

Week folder names match `YYYY-MM-DD` plus an optional ` (label)`. Card files are `.png` or `.jpg`. Breakfast `B1`/`B2`, lunch `L1`/`L2`, weekdays `Mon`–`Sun`, and `Bonus` follow the rules in the README. `preview` / `overview` images and the `Photos` folder do not count as a new menu. Dotfiles are denied. A path with `..` is 404. nginx sets `disable_symlinks on`. The scanner ignores a week folder whose real path is outside `RECIPES_ROOT`.

The SQLite file holds cooked marks, the show-cooked preference, posted preview menus, push subscriptions, and the weeks already announced. It lives on the `recipes-db` volume. Deleting that volume drops subscriptions and the announced-week record.

## Auth header for API callers

Public, no token:

- `GET /api/health`, `GET /health`, `GET /api/state`, `GET /api/push/vapid`
- Recipe listings and images
- The PWA itself

Bot and admin writes. Header is exactly:

```http
Authorization: Bearer <API_TOKEN>
```

`API_TOKEN` is the container environment value. One space after `Bearer`. Cloudflare Access headers are not a substitute. This app does not read `CF-Access-Client-Id` or `CF-Access-Client-Secret`.

Send that header on every:

- `PUT /api/menu` and `POST /api/menu`
- `POST /api/mcp` (initialize, notifications, `tools/list`, and `tools/call`)

A missing, wrong, or unset token is **401** with `WWW-Authenticate: Bearer realm="recipes"`. These routes can replace a week and send Web Push. They fail closed.

### What the menu bot must change

The bot that `PUT`s `/api/menu` (and any MCP client pointed at `/api/mcp`) must add the bearer header. Example for the menu write:

```bash
curl -X PUT https://recipes.example.com/api/menu \
  -H "Authorization: Bearer $API_TOKEN" \
  -H "Content-Type: application/json" \
  -d @menu.json
```

MCP client config:

```json
{
  "mcpServers": {
    "recipes": {
      "url": "https://recipes.example.com/api/mcp",
      "headers": {
        "Authorization": "Bearer <API_TOKEN>"
      }
    }
  }
}
```

`GET /api/state` stays callable with no token. The meal payload is unchanged. See [docs/bot-preview.md](docs/bot-preview.md).

### Phone writes (no token in the PWA)

These are called by the installed app. Putting `API_TOKEN` in the JavaScript would publish it. They are allowed when the bearer token is present, or when the browser is same-origin. With `PUBLIC_ORIGIN` unset, the `Origin` host must match `Host`. With `PUBLIC_ORIGIN` set, `Origin` or `Referer` must be that origin exactly. `Sec-Fetch-Site` must be `same-origin` when it is present. Anything else is **403**.

- `PUT /api/cooked`
- `PUT /api/prefs`
- `POST /api/cooked/union`
- `POST /api/push/subscribe`
- `POST /api/push/unsubscribe`

Subscribe and unsubscribe also have an 8 KiB body limit, a per-address rate limit (20 writes / 10 minutes), and a cap of 40 subscriptions. Re-saving an existing endpoint still works at the cap. Endpoints must be `https:` URLs on `web.push.apple.com` (or another `*.push.apple.com` host), `fcm.googleapis.com`, `updates.push.services.mozilla.com`, or `*.notify.windows.com`. Other hosts, including raw IP addresses, are rejected. A row that is already stored is deleted at send time and is not requested. `POST /api/push/diag` is not one of these: phones show the diagnostic on the page, and the server records it only when `PUSH_DIAG=1` and the bearer token is sent.

A non-browser client can still forge `Origin`, `Referer`, and `Sec-Fetch-Site`. It cannot post a menu or call MCP without `API_TOKEN`. A forged household write is bounded by the rate limit, the body size, the subscription cap, and the push-host allowlist.

Other API limits: 240 reads and 60 writes per minute per client address, 1 MiB body on `/api/cooked/union`, 64 KiB on menu and MCP. The in-memory limiter keeps at most 5000 keys and rejects a new address when that cap is full. nginx adds a coarse 30 requests/second cap per client address after `real_ip` (the TCP peer, unless that peer is a trusted proxy).

## Local run

```bash
npm ci
npm run build
npm run typecheck
npm test
```

`npm test` needs Playwright's Chromium (`npx playwright install chromium` once). The fixture server listens on `http://127.0.0.1:9876` and does not use `API_TOKEN`.

To exercise recipes-db by hand:

```bash
export API_TOKEN="$(openssl rand -base64 32)"
export DATA_PATH="/tmp/recipes.sqlite"
export PORT=8081
node server/persist.mjs
```

`GET http://127.0.0.1:8081/api/health` returns `{"ok":true}`. A menu write without the bearer header returns 401. The same write with `Authorization: Bearer $API_TOKEN` returns the household state.

## Docker Compose

From the repo, with a real `.env` (not `.env.example`) next to [`docker-compose.yml`](docker-compose.yml):

```bash
docker compose up -d
```

Compose refuses to start if `API_TOKEN`, `RECIPES_PATH`, `PUBLIC_HOSTNAME`, or `TUNNEL_UPSTREAM` is missing. `recipes-db-init` runs `chown -R 1000:1000 /data` so an existing `recipes.sqlite` and its `-wal`/`-shm` files are writable, then exits. `recipes-db` then runs as uid 1000, read-only, with all capabilities dropped, and with no published port. The viewer is `nginxinc/nginx-unprivileged` (uid nginx, not root). It renders `FRAME_ANCESTORS` into nginx at start.

Open `http://<host>:8095/app/`. The example compose file publishes `8095` and joins an external network named `cloudflare-net` for an optional tunnel. Drop that network if this host does not have it. Do not mount over `/usr/share/nginx/html`. Do not add a `ports` entry on `recipes-db`.

Health:

- Viewer: `curl -fsS http://127.0.0.1:8095/app/` returns the HTML shell (200, not the 301 from `/app`).
- Database, from a container on the compose network: `GET http://recipes-db:8081/api/health`.
- Through the proxy: `curl -fsS http://127.0.0.1:8095/api/health` returns `{"ok":true}`.

Security headers are on the viewer responses (CSP, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`). `frame-ancestors` comes from `FRAME_ANCESTORS` and defaults to `'self'`. Set it to each origin that embeds the page, including `'self'`. Modern browsers follow `frame-ancestors` when both that directive and `X-Frame-Options` are present. HSTS is intentionally absent from nginx so plain HTTP on a LAN port keeps working. Enable HSTS at the HTTPS edge (Cloudflare dashboard, or the Fly proxy, which sets it) for the public hostname only. Examples in this file use `recipes.example.com`.

## Verify

1. `curl -fsS http://127.0.0.1:8095/api/health`
2. `curl -fsS http://127.0.0.1:8095/app/` and confirm the response contains `Content-Security-Policy` and does not contain `Strict-Transport-Security`.
3. `curl -s -o /dev/null -w '%{http_code}' -X PUT http://127.0.0.1:8095/api/menu -H 'Content-Type: application/json' -d '{"week":"2026-11-09 (Nov 9-15)","meals":[]}'` is `401`.
4. The same request with `Authorization: Bearer <API_TOKEN>` is `200`.
5. Open `/app/`, pick a week, open a card. The service worker is `/app/sw.js`. Notify still loads `GET /api/push/vapid` from the page when the keys are set.

`npm test` is the automated check. It includes unauthenticated menu/MCP → 401, authenticated menu/MCP → success, household writes without `Origin` → 403, and the same writes with a matching `Origin` → success.

## Fly.io

Checked **2026-12-14** on Fly's own docs. Fly's [changelog](https://fly.io/changelog/) lists the Free plan on 2026-11-23.

- [Free plan](https://fly.io/docs/about/free-plan)
- [Fly.io resource pricing](https://fly.io/docs/about/pricing/)
- [Free waiver for bills under $5](https://fly.io/docs/about/free-waiver)
- [`fly.toml` reference](https://fly.io/docs/reference/configuration/)

This app runs free on Fly's [Free plan](https://fly.io/docs/about/free-plan). The plan is the personal organization. A card on file is required for the **$5** of usage each month. With no card, the account gets **$1** once, and that credit expires after **7 days**. While that credit is in use, Fly stops each Machine after 5 minutes of continuous runtime, even if it is busy or autostop is off. The $1 credit does not run this always-on app. Usage over **$5** in a month moves the organization to Pay As You Go and the Machine keeps running. Pay As You Go bills that whole month's usage at standard rates, including the part the $5 had covered. The [legacy waiver](https://fly.io/docs/about/free-waiver) (a personal Pay As You Go bill under $5 is not charged) is for existing organizations. New organizations start on the Free plan.

[`fly.toml`](fly.toml) is one Machine: `shared-cpu-1x`, **512MB**, `primary_region = "iad"`, `min_machines_running = 1`, `auto_stop_machines = "off"`, and one **1GB** volume (`recipes_data`). Deploy with `fly deploy --ha=false`. A default `fly deploy` starts two Machines.

Prices are for Ashburn (`iad`) and Secaucus (`ewr`), per 30 days of continuous runtime, from the [pricing page](https://fly.io/docs/about/pricing/): `shared-cpu-1x` 256MB **$2.19**, 512MB **$3.69**, 1GB **$6.70**. A volume is **$0.15 per GB** of provisioned size. Outbound internet data is **$0.02/GB** in North America and Europe. Shared IPv4 is included. Dedicated IPv4 addresses are off the Free plan (**$2/month** on Pay As You Go). The first 10GB of volume snapshots each month are free.

`fly.toml` uses the 512MB Machine (**$3.69**) plus the 1GB volume (**$0.15**): **$3.84** before outbound data. That usage is inside the $5, so the Free plan covers it. **$2.19** is the 256MB Machine on the same table. Machines are billed by the second, so a 31-day month costs slightly more than the 30-day table and stays under $5 at this size. About **58GB** of outbound data in a 30-day month, on top of this Machine and volume, is where usage reaches $5 at the North America and Europe rate of **$0.02/GB** (`(5 - 3.84) / 0.02`). Traffic served from an edge in another region is billed at that edge's rate in both directions: **$0.04/GB** in Asia Pacific, Oceania, and South America, or **$0.12/GB** in Africa and India. Two 512MB Machines plus this volume are **$7.53** per 30 days, which is over $5. A 5GB volume, the Free plan maximum, is **$0.75**; with this Machine that is **$4.44** before outbound data.

Web Push and the recipe-folder scan need the Machine running. Do not autostop it.

### Deploy on Fly

```bash
fly apps create recipes-viewer
fly volumes create recipes_data --region iad --size 1
fly secrets set \
  API_TOKEN="$(openssl rand -base64 32)" \
  VAPID_PUBLIC_KEY="..." \
  VAPID_PRIVATE_KEY="..." \
  VAPID_SUBJECT="mailto:you@example.com"
# Optional: fly secrets set PUBLIC_ORIGIN="https://recipes.example.com" FRAME_ANCESTORS="'self'"
fly deploy --ha=false
```

`fly deploy` builds the `fly` target in the [`Dockerfile`](Dockerfile): nginx on 8080 and recipes-db on `127.0.0.1:8081`, one volume at `/data` (`recipes.sqlite` and `/data/recipes`). Copy week folders onto that volume (for example `fly ssh sftp` or `fly ssh console`) before expecting cards. Health checks are `GET /app/` and `GET /api/health`. Fly Proxy adds `Strict-Transport-Security` on the public HTTPS service. Confirm the file with `fly config validate`.

Change `app` in `fly.toml` if `recipes-viewer` is already taken. The name is global.

## Oracle Cloud Always Free

This is a host that can run both processes, keep a disk, and open outbound HTTPS for Web Push, at no instance charge. Checked **2026-12-05** on [Always Free Resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

In the home region, for the life of the account:

- Up to two AMD `VM.Standard.E2.1.Micro` instances (1 GB RAM each), and Ampere `VM.Standard.A1.Flex` capacity of **2 OCPUs and 12 GB RAM** (Always Free tenancies; the page states the first 1,500 OCPU hours and 9,000 GB hours per month, which is that size run all month).
- **200 GB** of combined boot and block volume storage, and five volume backups.
- Outbound networking on the instance's public IP.

Use one Ampere instance (1 OCPU, 6 GB is enough) or one E2.1.Micro. Put the recipes directory and Docker data on the block storage that comes with the account. A 50 GB boot volume is the usual default and counts toward the 200 GB.

Oracle can **reclaim an idle Always Free compute instance**. The same page says an instance may be reclaimed when, for 7 days, CPU utilization for the 95th percentile is under 20%, network utilization is under 20%, and (Ampere only) memory utilization is under 20%. A quiet family site can look idle. That is a real limit of this free tier, not a reason to generate fake load. If the instance is reclaimed, create it again and restore the volume backup. Always Free shapes also sometimes return "out of host capacity"; the page says to try another availability domain or wait.

### Deploy on Oracle

1. Create an Always Free Ubuntu or Oracle Linux instance in the home region. Paste [`deploy/oracle/cloud-init.yaml`](deploy/oracle/cloud-init.yaml) as user-data if you want Docker installed on first boot. Open TCP 80 (and 443 if you terminate TLS on the VM).
2. Copy [`deploy/oracle/docker-compose.yml`](deploy/oracle/docker-compose.yml) and a filled `.env` to `/opt/recipes/`. Put week folders in `/opt/recipes/recipes`.
3. `docker compose -f /opt/recipes/docker-compose.yml up -d`
4. Point DNS at the instance. Substitute `recipes.example.com` with your hostname. Terminate HTTPS on the VM or put a tunnel or proxy in front of it. The compose file publishes only port 80 on the VM. recipes-db has no host port.
5. `curl -fsS http://127.0.0.1/api/health` on the VM, then the same 401 / bearer checks as above against `/api/menu`.

The cloud-init file only installs Docker and creates `/opt/recipes/recipes`. It does not pull images or embed secrets.

## Existing Docker host

[`docker-compose.yml`](docker-compose.yml) reads the host path and tunnel labels from `.env`. After the images are pulled:

1. Copy [`.env.example`](.env.example) to `.env`. Set `API_TOKEN` (`openssl rand -base64 32`), `RECIPES_PATH` (the host directory of week folders), `PUBLIC_HOSTNAME` (the hostname the tunnel publishes), and `TUNNEL_UPSTREAM` (the URL the tunnel uses to reach the published port). Set `FRAME_ANCESTORS` to the origins that embed the page. Set `TRUSTED_PROXY_CIDRS` to the docker network CIDR the tunnel connector uses. Set `PUBLIC_ORIGIN` to the public origin when you want household writes checked against it. Set `VAPID_*` from `npm run vapid` if you want push. Do not commit `.env`.
2. Recreate the stack so `recipes-db-init` runs `chown -R` on the volume and `recipes-db` starts as uid 1000. The default viewer image is `ghcr.io/rkanson/weekly-recipes:latest` and the default database image is `ghcr.io/rkanson/weekly-recipes:db`. Pull both from the same release.
3. Give the menu bot the `Authorization: Bearer <API_TOKEN>` header on `PUT`/`POST /api/menu` and on every `/api/mcp` request. Leave `GET /api/state` unchanged.
4. Do not publish `recipes-db`. Do not put the token in the PWA. Phones keep working: cooked marks and Notify are same-origin and do not send the token.
5. Optional: enable HSTS at the HTTPS edge for the public hostname only.

Outbound Web Push from recipes-db goes only to `https://web.push.apple.com` (and other `*.push.apple.com` hosts), `https://fcm.googleapis.com`, `https://updates.push.services.mozilla.com`, and `https://*.notify.windows.com`.
