# Posting a preview week

The household viewer can show next week's recipes before the card pictures exist. A bot writes that list once. Two doors reach the same stored list:

- **HTTP** `PUT` or `POST /api/menu` for a script or any agent that can send JSON.
- **MCP** `https://recipes.example.com/api/mcp` for an agent that already calls tools.

A write on either door replaces that week. A later write on the other door replaces it again. `GET /api/state` and the MCP tool `list_preview_menus` both read the list the last write saved.

The first time a week is stored, phones that opted in get one notification named with that week. Replacing the week does not send another. Clearing it does not either.

Cloudflare Access is the only check. Send the service token on every request, HTTP or MCP. This app does not read the token.

```
CF-Access-Client-Id: <service-token-id>
CF-Access-Client-Secret: <service-token-secret>
```

## What to send

The week name is the folder name the card images will use:

```
2026-11-09 (Nov 9-15)
```

Each meal is a slot plus a title. The title's dish name is the card filename. A side can sit in the title after `with` or `over`, or after `&` when the dish name is already a few words. That side is shown under the dish and is not part of the filename. `detail` is the same line when the title should stay the dish name only.

| Slot | Card filename the bot will create |
| --- | --- |
| `B1`, `B2` | `B1 - Berry Yogurt Bowls.png` |
| `L1`, `L2` | `L1 - Hummus Veggie Plates.png` |
| `Mon` through `Sun` | `Mon - Turkey Tacos.png` |
| `Bonus` | `Bonus - Peanut Butter Cookies.png` |

`files` can be those filenames instead of `meals`. An empty `meals` list removes the preview for that week. Card images already in the folder are left alone.

The viewer adds a **Preview** week as soon as the list is stored, even when the week folder does not exist yet. **Menu** in the week picker, and `/app/menu`, lists every posted meal. On an earlier week, a card under the header names the next posted week. When a card image with the same dish name arrives, that row opens the picture. A different filename leaves the preview row up next to the real card.

## One week, either door

This is the menu used in both examples below.

```json
{
  "week": "2026-11-09 (Nov 9-15)",
  "meals": [
    { "slot": "B1", "title": "Berry Yogurt Bowls" },
    { "slot": "L1", "title": "Hummus Veggie Plates" },
    { "slot": "Mon", "title": "Turkey Tacos" },
    { "slot": "Tue", "title": "Sheet-Pan Chicken" },
    { "slot": "Wed", "title": "Beef Stir Fry" },
    { "slot": "Thu", "title": "Taco Salad" },
    { "slot": "Fri", "title": "Pork Chops" },
    { "slot": "Sat", "title": "Chili" },
    { "slot": "Sun", "title": "Soup" },
    { "slot": "Bonus", "title": "Peanut Butter Cookies" }
  ]
}
```

### MCP

Connect the agent once:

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

The server is stateless streamable HTTP. It answers a single JSON-RPC result, or one `event: message` SSE frame when the client asks for `text/event-stream`. It does not keep a session.

Tools:

- `list_preview_menus` — no arguments. What is posted right now.
- `post_week_menu` — `week` and `meals` (`slot`, `title`). Optional `files`. Replaces that week. Empty `meals` removes it.
- `clear_week_menu` — `week`.

An agent that speaks MCP itself, without a config file, posts the same menu with `tools/call`:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "post_week_menu",
    "arguments": {
      "week": "2026-11-09 (Nov 9-15)",
      "meals": [
        { "slot": "B1", "title": "Berry Yogurt Bowls" },
        { "slot": "Mon", "title": "Turkey Tacos" },
        { "slot": "Bonus", "title": "Peanut Butter Cookies" }
      ]
    }
  }
}
```

`POST` that body to `https://recipes.example.com/api/mcp` with the two Cloudflare headers and `Content-Type: application/json`. Call `initialize` first if the client requires a handshake. `notifications/initialized` is accepted and has no result.

### HTTP

The same menu, for a script or an agent that does not use MCP:

```bash
curl -X PUT https://recipes.example.com/api/menu \
  -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
  -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
  -H "Content-Type: application/json" \
  -d @menu.json
```

`POST /api/menu` is the same write. The response is the household state. `menus` is the preview list:

```json
{
  "cooked": [],
  "showCooked": null,
  "menus": [
    {
      "week": "2026-11-09 (Nov 9-15)",
      "files": [
        "B1 - Berry Yogurt Bowls.png",
        "Mon - Turkey Tacos.png",
        "Bonus - Peanut Butter Cookies.png"
      ]
    }
  ]
}
```

Read it back without writing:

```bash
curl https://recipes.example.com/api/state \
  -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
  -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET"
```

Clear that week:

```bash
curl -X PUT https://recipes.example.com/api/menu \
  -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
  -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"week":"2026-11-09 (Nov 9-15)","meals":[]}'
```

## Using both in one run

A typical grocery-bot run mixes them. Order does not matter. The last successful write for a week is the one the phones show.

1. `list_preview_menus`. If this week is already posted, stop.
2. `post_week_menu` with the approved meals. Phones show **Menu · Nov 9-15** on the next refresh, and **Nov 9-15 · Preview** in the week picker.
3. `GET /api/state` from the card builder, which is not an MCP client. Build only the filenames in `menus[].files`.
4. Write those PNG files into the week folder on Drive. The viewer swaps each matching tile from text to the card. No second post is required.
5. If a title changed after the cards were named, `clear_week_menu` or `PUT /api/menu` with `"meals": []` drops the stale preview. Leaving the list in place is fine when the filenames match.

Posting the HTTP body after step 2 replaces the MCP post. Calling `post_week_menu` after the curl replaces the HTTP post. Do not send both unless the second one is the correction.
