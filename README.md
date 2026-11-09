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

Posting again replaces that week. An empty meal list removes it. The site is already behind Cloudflare Access, so the bot sends its service token on the request. This app does not check the token itself.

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
       volumes:
         - recipes-db:/data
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

Pull a new tag or `latest`, then recreate the container. Recipe files on disk are unchanged.

### Custom nginx

To change CSP / `frame-ancestors` or other headers, mount your own config:

```yaml
volumes:
  - /path/to/nginx.conf:/etc/nginx/conf.d/default.conf:ro
```

Start from [`docker/nginx.conf`](docker/nginx.conf) (recipe root is `/recipes`, not `/usr/share/nginx/html`). Serve `sw.js` at `/sw.js` (site scope) as well as under `/app/` if you use a custom config, so offline recipe images work. Keep the `/api/` proxy to `recipes-db:8081` or cooked marks stay on each phone.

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
