import { readState, setMenu } from './db.mjs';
import { publishMenu } from './push.mjs';

const PROTOCOL = '2025-03-26';
const SUPPORTED = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);

const mealSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['slot', 'title'],
  properties: {
    slot: {
      type: 'string',
      description: 'B1, B2, L1, L2, Mon through Sun, or Bonus.'
    },
    title: {
      type: 'string',
      description:
        'Dish name for the card file. A side after "with", "over", or a trailing "&" is shown under the dish and left off the filename. Example: "Beef Chili Bowls with Avocado & Cheese".'
    },
    detail: {
      type: 'string',
      description: 'Optional side line when it is not already in the title, such as "with avocado and berries". The title stays the card name.'
    }
  }
};

const weekSchema = {
  type: 'string',
  description: 'Week folder name, for example 2026-11-09 (Nov 9-15).'
};

export const TOOLS = [
  {
    name: 'post_week_menu',
    description:
      'Post an upcoming week of recipes so the household can preview them before card images exist. Replaces any menu already posted for that week. An empty meals list removes the preview.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['week', 'meals'],
      properties: {
        week: weekSchema,
        meals: { type: 'array', items: mealSchema },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional exact card filenames, such as Mon - Turkey Tacos.png.'
        }
      }
    }
  },
  {
    name: 'clear_week_menu',
    description: 'Remove the preview menu for one week. Card images already in the folder are left alone.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['week'],
      properties: { week: weekSchema }
    }
  },
  {
    name: 'list_preview_menus',
    description: 'List preview menus that have been posted. Card images with the same names replace those tiles in the viewer.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} }
  }
];

function rpcError(id, code, message) {
  return { status: 200, body: { jsonrpc: '2.0', id: id ?? null, error: { code, message } } };
}

function rpcResult(id, result) {
  return { status: 200, body: { jsonrpc: '2.0', id, result } };
}

function toolText(text, isError) {
  return {
    content: [{ type: 'text', text }],
    isError: !!isError
  };
}

function summarize(week, menu) {
  const files = menu && menu.files ? menu.files : [];
  if (!files.length) return 'Removed the preview menu for ' + week + '.';
  const lines = files
    .map((file) => '- ' + file + (menu.details && menu.details[file] ? ' — ' + menu.details[file] : ''))
    .join('\n');
  return (
    'Posted ' +
    files.length +
    ' recipes for ' +
    week +
    '. They show as a Preview week until card images with these names are in the folder.\n' +
    lines
  );
}

async function callTool(db, name, args, push) {
  const input = args && typeof args === 'object' ? args : {};
  if (name === 'list_preview_menus') {
    const menus = readState(db).menus;
    return toolText(menus.length ? JSON.stringify(menus, null, 2) : 'No preview menus posted.');
  }
  if (name === 'clear_week_menu') {
    const state = setMenu(db, { week: input.week, meals: [] });
    const still = state.menus.find((menu) => menu.week === input.week);
    return toolText(summarize(input.week, still || { files: [] }));
  }
  if (name === 'post_week_menu') {
    const state = await publishMenu(db, input, push);
    const saved = state.menus.find((menu) => menu.week === input.week);
    return toolText(summarize(input.week, saved || { files: [] }));
  }
  return toolText('Unknown tool: ' + name, true);
}

/** One JSON-RPC message for the stateless MCP endpoint. Notifications return status 202. */
export async function handleMcpMessage(db, message, push) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return rpcError(null, -32600, 'invalid request');
  }
  const { id, method, params } = message;
  if (message.jsonrpc !== '2.0' || typeof method !== 'string') return rpcError(id ?? null, -32600, 'invalid request');
  if (id === undefined) {
    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      return { status: 202, body: null };
    }
    return rpcError(null, -32600, 'invalid request');
  }
  if (method === 'initialize') {
    const requested = params && params.protocolVersion;
    const protocolVersion = SUPPORTED.has(requested) ? requested : PROTOCOL;
    return rpcResult(id, {
      protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'recipes-viewer', version: '1' }
    });
  }
  if (method === 'ping' || method === 'logging/setLevel') return rpcResult(id, {});
  if (method === 'tools/list') return rpcResult(id, { tools: TOOLS });
  if (method === 'tools/call') {
    const name = params && params.name;
    const args = params && params.arguments;
    try {
      return rpcResult(id, await callTool(db, name, args, push));
    } catch (err) {
      const messageText = err instanceof Error ? err.message : 'bad request';
      return rpcResult(id, toolText(messageText, true));
    }
  }
  return rpcError(id, -32601, 'method not found');
}

export function wantsEventStream(req) {
  const accept = String(req.headers.accept || '');
  return accept.includes('text/event-stream');
}

export function writeMcp(res, req, outcome) {
  if (outcome.status === 202) {
    res.writeHead(202);
    res.end();
    return;
  }
  const payload = JSON.stringify(outcome.body);
  if (wantsEventStream(req)) {
    res.writeHead(outcome.status, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'close'
    });
    res.end('event: message\ndata: ' + payload + '\n\n');
    return;
  }
  res.writeHead(outcome.status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}
