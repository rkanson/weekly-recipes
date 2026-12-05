import { createHash, timingSafeEqual } from 'node:crypto';

const MIN_TOKEN = 16;
const MAX_TOKEN = 512;

/** One header value. Node may hand over a string array. */
export function headerValue(value) {
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : '';
  return typeof value === 'string' ? value : '';
}

/** Token from `Authorization: Bearer <token>`. Empty when the header is absent or malformed. */
export function bearerToken(header) {
  const value = headerValue(header).trim();
  const match = /^Bearer (\S+)$/i.exec(value);
  if (!match) return '';
  return match[1].length <= MAX_TOKEN ? match[1] : '';
}

/**
 * Constant-time comparison of a presented secret and the configured one.
 * Fail closed: missing, short, or oversized expected tokens never match.
 * Both sides are hashed so the compare itself does not leak the secret's length.
 */
export function tokensEqual(provided, expected) {
  const secret = typeof expected === 'string' ? expected : '';
  const given = typeof provided === 'string' && provided.length <= MAX_TOKEN ? provided : '';
  const a = createHash('sha256').update(given, 'utf8').digest();
  const b = createHash('sha256').update(secret, 'utf8').digest();
  const same = timingSafeEqual(a, b);
  return secret.length >= MIN_TOKEN && given.length > 0 && same;
}

export function authorized(req, apiToken) {
  return tokensEqual(bearerToken(req.headers.authorization), apiToken);
}

function isHttpOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * Browser writes from the household PWA.
 * The page is public, so it cannot hold API_TOKEN.
 * When `publicOrigin` is set, Origin (or Referer) must be that origin exactly.
 * When it is unset, the Origin host must match Host, which keeps a LAN port working.
 * Sec-Fetch-Site must be `same-origin` when the header is present.
 * A non-browser client can still forge Origin, Referer, and Sec-Fetch-Site.
 * Menu and MCP writes do not use this check. Push endpoints are allowlisted,
 * and the subscription cap and rate limit bound a forged household write.
 */
export function sameOrigin(req, publicOrigin) {
  const site = headerValue(req.headers['sec-fetch-site']).trim().toLowerCase();
  if (site && site !== 'same-origin') return false;
  const originHeader = headerValue(req.headers.origin).trim();
  let raw = '';
  if (originHeader && originHeader !== 'null') raw = originHeader;
  else if (!originHeader) raw = headerValue(req.headers.referer || req.headers.referrer).trim();
  const url = raw ? isHttpOrigin(raw) : null;
  if (!url) return false;
  if (typeof publicOrigin === 'string' && publicOrigin.trim()) {
    const expected = isHttpOrigin(publicOrigin.trim());
    if (!expected) return false;
    return url.origin === expected.origin;
  }
  const host = headerValue(req.headers.host).trim().toLowerCase();
  if (!host || /[\s/\\]/.test(host)) return false;
  return canonicalHost(url.host, url.protocol) === canonicalHost(host, url.protocol);
}

/** Drop the default port so https://host and Host: host:443 are the same site. */
function canonicalHost(host, protocol) {
  const value = host.toLowerCase();
  if (protocol === 'https:' && value.endsWith(':443')) return value.slice(0, -4);
  if (protocol === 'http:' && value.endsWith(':80')) return value.slice(0, -3);
  return value;
}

const SAFE_MESSAGE = /^[A-Za-z0-9][A-Za-z0-9 ,.'():_-]{0,159}$/;

/** Client-facing error text. Hides engine paths, stacks, and sqlite details. */
export function publicError(err) {
  const status = err && Number.isInteger(err.status) ? err.status : 0;
  const message = err instanceof Error ? err.message : '';
  const leaked = /sqlite|node:|cannot read|undefined|EACCES|ENOENT|[/\\]|\n/i.test(message);
  const safe = !leaked && SAFE_MESSAGE.test(message);
  if (safe && (status === 0 || (status >= 400 && status < 600 && status !== 500))) {
    return { status: status || 400, message };
  }
  if (status === 413) return { status: 413, message: 'body too large' };
  if (status >= 400 && status < 500) return { status, message: 'bad request' };
  return { status: 500, message: 'bad request' };
}
