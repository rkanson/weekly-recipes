# Weekly Recipes viewer

Static recipe card viewer served by nginx. Week folders and images are read from a host directory via JSON autoindex; the web app ships inside the container image.

### Recipe file names (per week folder)

The grid has a **Breakfast** section, a **Lunch** section, a section per **weekday**, and a **Bonus** section.

- Breakfast and lunch for the week: `B1 - Berry Yogurt & Oat Bowls.png`, `L2 - Hummus Veggie Snack Plates.png`
- Weekday dinner: `Mon - Turkey Tacos.png` or `Wednesday Stir Fry.png`
- Bonus: `Bonus - Brownies.png`

A meal-slot prefix is ignored when the rest of the name is a weekday or bonus (`D1 Wed - Stir Fry.png`, `3 Wed - Stir Fry.png`, `B1 Saturday Eggs.png` still land on that day or on Bonus). If the same dish is also saved under the plain weekday or bonus name, only that copy is shown.

A file that is only a breakfast or lunch slot (`B1 - Oat Bowls.png`, `L2 - Salad.png`) is listed under Breakfast or Lunch. A dinner file that is only a meal slot, such as `D1 Turkey Tacos.png`, is not listed — dinners are named by weekday.

### Cooked / hide

In the full-screen viewer, tap **✓** to mark the open recipe as cooked. Cooked cards leave the week grid. **Show cooked** in the header brings them back (struck through, with a Cooked label); it does not mark the week done. Tap it again (**Hide cooked**) to hide them. Open a card and tap **✓** to unmark it.

Those marks are stored in one SQLite database for the household. Marking a recipe cooked or uncooked updates every phone: other phones that already have Recipes open pick it up within a few seconds. The first time a phone connects, the cooked marks already saved on that phone are added to the shared list. The browser keeps a local copy when the database is unreachable and catches up when it returns. **Show cooked** is a view preference stored with that same database.

**Keep screen on** is at the top of an open recipe. Tap it while cooking so the phone does not sleep. It uses the screen wake lock when the browser allows it, and a silent looping video otherwise (including plain `http://` on the LAN, where the wake lock API is unavailable). Pull down on the week list to refresh.

**All uncooked** in the week menu lists every recipe that is not marked cooked, from every week. The newest week is first. Each card is labeled with its day. Marking one cooked removes it from that list. **Show cooked** includes the cooked cards there too.

### Upcoming week preview

The grocery bot can post next week's recipes before the card pictures exist. **Menu** in the week picker lists every posted meal, newest week first. Open it at `/app/menu`. A meal that already has a card opens that card. The others say the picture is still coming. On an earlier week, a **Menu** card under the header names the next posted week and opens that list.

That week also shows up in the week picker with **Preview** on it. Before any card pictures are in the folder, the week is the same meal list. A meal without a picture yet is a short tile with the dish name. When the card image arrives, the picture replaces that tile.

Posting again replaces that week. An empty meal list removes it. The first time a week is posted, phones that turned on **Notify** get one push named with that week. Posting the same week again does not send another. The site is already behind Cloudflare Access, so the bot sends its service token on the request. This app does not check the token itself.

HTTP and MCP write the same list. A bot can use either, or both in one run (for example post with MCP, then have the card builder read `GET /api/state`). [docs/bot-preview.md](docs/bot-preview.md) shows that sequence, the shared meal payload, and both calls.

```http
PUT /api/menu
CF-Access-Client-Id: <service-token-id>
CF-Access-Client-Secret: <service-token-secret>
Content-Type: application/json

{
  "week": "2026-11-09 (Nov 9-15)",
  "meals": [
    { "slot": "B1", "title": "Berry Yogurt Bowls" },
    { "slot": "L1", "title": "Hummus Veggie Plates" },
    { "slot": "Mon", "title": "Turkey Tacos" },
    { "slot": "Bonus", "title": "Peanut Butter Cookies" }
  ]
}
```

Slots are `B1`/`B2`, `L1`/`L2`, `Mon` through `Sun`, and `Bonus`. The dish name is the card filename (`Mon - Turkey Tacos.png`). A side written after `with` or `over`, or after `&` once the dish name is already a few words, stays on the menu under the dish and is left off the filename (`Beef Chili Bowls with Avocado & Cheese` is the card `Fri - Beef Chili Bowls.png` and the line `with Avocado & Cheese`). `detail` is that same line when you want the title to stay the dish name. `files` can be those filenames instead of `meals`. `POST /api/menu` does the same thing.

The same actions are available over MCP at `https://recipes.example.com/api/mcp` (stateless streamable HTTP). Point the bot at that URL and send the Cloudflare Access service token on every request. Tools:

- `post_week_menu` — `week` plus `meals` (`slot`, `title`). Replaces that week. An empty `meals` list removes it.
- `clear_week_menu` — `week`.
- `list_preview_menus` — what is posted right now.

```json
{
  "mcpServers": {
    "recipes": {
      "url": "https://recipes.example.com/api/mcp",
      "headers": {
        "CF-Access-Client-Id": "<service-token-id>",
        "CF-Access-Client-Secret": "<service-token-secret>"
      }
    }
  }
}
```

### Menu notifications

**Notify** in the header turns Web Push on or off for this device. The permission prompt comes from that tap. The button stays visible when push cannot be turned on, and the page says why. On an iPhone, Recipes has to be the Home Screen app (iOS 16.4 or later); a Safari tab cannot subscribe, and the button says so.

The installed app opens `/app/`. Its service worker is `/app/sw.js` with that same scope, which is the manifest scope. After this update, delete the Home Screen icon and add Recipes again so the iPhone uses the new start URL.

The notification's title is the week name, for example **Nov 9-15**. Tapping it opens that week (`/app/2026-11-09`).

A week is announced once. A correction, a second post of the same week, a restart, or a Drive re-sync does not send it again. The first time the keys below are set, menus and week folders that are already stored are recorded and not announced. Only a week that shows up after that is sent.

Two things count as a new menu, and the first one wins:

- A non-empty preview posted with `PUT` / `POST /api/menu` or MCP `post_week_menu`.
- A week folder in the Recipes mirror that contains a recipe image. `recipes-db` checks that folder once a minute. An empty folder, a `preview` / `overview` image, and the Photos folder do not count. Card pictures arriving later for a week that was already posted do not send a second notification.

Subscriptions live in the same SQLite file as cooked marks, on the `recipes-db` volume. A subscription is deleted when the push service responds 404 or 410.

The page calls these on the same origin, with cookies (`credentials: 'same-origin'`), so the browser sends the Cloudflare Access `CF_Authorization` cookie:

- `GET /api/push/vapid`
- `POST /api/push/subscribe`
- `POST /api/push/unsubscribe`

The service worker script `/app/sw.js` is fetched by the browser, not as a normal page request. A service worker cannot follow a login redirect. If nginx never logs `GET /app/sw.js` while the phone is logging `push-diag` lines that include a register error, Cloudflare Access is answering that URL before the origin. Bypass Access for `/app/sw.js` (and `/sw.js` if you keep the fallback). The script has no secrets. Do not bypass `/api/push/subscribe`.

nginx already proxies `/api/` to `recipes-db` and forwards that cookie. No new hostname, no CORS change, and no Access bypass. Do not publish `/api/push` around Access. Family phones are already signed in. The grocery bot does not call these routes.

If the Access application is limited to some paths and leaves out `/api/`, include `/api/` (the app already needs it for cooked marks and menus).

Delivery is the database container calling out to the browser vendor. It does not go back through the Dockflare tunnel:

- `https://web.push.apple.com` for iPhone Home Screen apps
- `https://fcm.googleapis.com` for Chrome and Android
- `https://updates.push.services.mozilla.com` for Firefox

Dockflare labels stay as they are. If the NAS firewall blocks outbound HTTPS, allow those hosts. Tapping the notification opens `https://recipes.example.com/app/<date>`, which still goes through Access. An expired session shows the Access login until you sign in again.

Generate a key pair somewhere with Node. Do not commit it.

```bash
npm ci
npm run vapid
```

Or without this repo:

```bash
docker run --rm node:22-alpine npx --yes web-push@3.6.7 generate-vapid-keys --json
```

On the NAS, put this in `.env` next to `docker-compose.yml`. Compose fills `${VAPID_*}` from that file. If Container Manager does not substitute it, set the same three variables on the `recipes-db` service in the project editor.

```
VAPID_PUBLIC_KEY=<public key>
VAPID_PRIVATE_KEY=<private key>
VAPID_SUBJECT=mailto:you@example.com
```

`VAPID_SUBJECT` has to be a `mailto:` or `https:` URL. Apple and Google require one. Use a mailbox you read. `recipes-db` also mounts the Recipes folder read-only (`RECIPES_ROOT=/recipes`) so a week that only arrives from Drive can be announced. `MENU_POLL_MS` defaults to 60000. Values under 1000 are ignored. Subscriptions have to be `https:` URLs. The browser vendors' push services are.

Leave the keys empty to run without notifications. Cooked marks keep working. Recreating the container keeps the `recipes-db` volume, so subscriptions and announced weeks survive an upgrade. Deleting that volume drops both. Phones tap **Notify** again, and only a menu that arrives after the new start is announced.

## Run on a NAS (Docker)

1. Publish a release (tag `v*`, e.g. `v1.0.0`) or use `ghcr.io/rkanson/recipes-viewer:latest` after the first release build.
2. Leave the GHCR package **private** (default). Log the NAS into `ghcr.io` once (see below).
3. Use the included [`docker-compose.yml`](docker-compose.yml). The recipe tree is a read-only mount, and cooked state lives on a named volume:

   ```yaml
   services:
     recipes-viewer:
       image: ghcr.io/rkanson/recipes-viewer:latest
       volumes:
         - /path/to/Recipes:/recipes:ro
     recipes-db:
       image: ghcr.io/rkanson/recipes-viewer:db
       environment:
         VAPID_PUBLIC_KEY: ${VAPID_PUBLIC_KEY:-}
         VAPID_PRIVATE_KEY: ${VAPID_PRIVATE_KEY:-}
         VAPID_SUBJECT: ${VAPID_SUBJECT:-mailto:you@example.com}
         RECIPES_ROOT: /recipes
       volumes:
         - recipes-db:/data
         - /path/to/Recipes:/recipes:ro
   volumes:
     recipes-db:
   ```

   Keep the database service named `recipes-db`. The viewer proxies `/api/` to that name. Pin both images from the same release (`latest` and `db`, or `v1.2.3` and `db-1.2.3`).

   Do **not** mount over `/usr/share/nginx/html`; the SPA lives in the image under `/usr/share/nginx/html/app/`.

4. Open `http://<host>:8095/app` (port is configurable).

### Synology + private GHCR

1. GitHub → **Settings → Developer settings → Personal access tokens** → create a token with **`read:packages`** (classic PAT is fine).
2. Synology **Container Manager → Registry → Add**:
   - URL: `https://ghcr.io`
   - Username: your GitHub username
   - Password: the PAT (not your GitHub password)
3. Create the project from [`docker-compose.yml`](docker-compose.yml) (or download the compose file from the GitHub Release). Image reference:

   `ghcr.io/rkanson/recipes-viewer:v1.0.0` (or whatever tag you released)

4. If pull fails with “denied”, confirm the package exists under **Packages** on GitHub and the token has `read:packages`.

### Upgrades

Pull a new tag or `latest`, then recreate the container. Recipe files on disk are unchanged. The `recipes-db` volume keeps cooked marks, posted menus, push subscriptions, and the weeks already announced.

### Custom nginx

To change CSP / `frame-ancestors` or other headers, mount your own config:

```yaml
volumes:
  - /path/to/nginx.conf:/etc/nginx/conf.d/default.conf:ro
```

Start from [`docker/nginx.conf`](docker/nginx.conf) (recipe root is `/recipes`, not `/usr/share/nginx/html`). Serve the app at `/app/` and redirect `/app` there. Serve `sw.js` at `/app/sw.js` as well as `/sw.js` if you use a custom config, so the Home Screen app and offline recipe images work. Keep the `/api/` proxy to `recipes-db:8081` or cooked marks stay on each phone.

## Development

Source lives in `src/` (TypeScript, ES modules). The bundled `app.js` is generated at build time.

```bash
npm ci
npm run build    # writes app.js
npm run typecheck
npm test         # SQLite API tests, then Playwright against tests/fixtures
```

The Docker image runs `npm run build` in a multi-stage build. After editing the app, cut a new release tag to rebuild and publish.

## Releases

Merges to `main` are versioned with [autotag](https://github.com/autotag-dev/autotag): the **Autotag** workflow creates the next `v*` tag from commit messages, pushes it, and the **Release** workflow builds the image and publishes a GitHub Release.

Version bumps (include in the merge commit message or PR title):

- `[major]` or `#major` — breaking change (e.g. `v2.0.0`)
- `[minor]` or `#minor` — new feature (e.g. `v1.1.0`)
- `[patch]` or `#patch` — bug fix (omit for a default patch bump)

You can still push a `v*` tag manually from your machine; that triggers **Release** on the tag push. Tags created inside **Autotag** use `GITHUB_TOKEN`, which does not start other workflows on GitHub, so **Autotag** runs **Release** in the same pipeline after pushing the tag.

If a release was skipped, run **Release** manually (Actions → Release → Run workflow) and enter the tag (e.g. `v1.0.3`).
