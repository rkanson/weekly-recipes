const V4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const V6 = /^[0-9a-f:.]{2,64}$/i;

export function isIp(value) {
  if (typeof value !== 'string') return false;
  const ip = value.trim();
  if (V4.test(ip)) {
    return ip.split('.').every((part) => {
      const n = Number(part);
      return n >= 0 && n <= 255 && String(n) === String(Number(part));
    });
  }
  return ip.includes(':') && V6.test(ip);
}

const TRUSTED_HEADERS = new Set(['cf-connecting-ip', 'fly-client-ip']);

/**
 * Header name Node may treat as the client address.
 * `cf-connecting-ip` and `fly-client-ip` are accepted. Anything else, including
 * an empty value and `none`, means the socket address only.
 */
export function trustProxyHeader(value) {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return TRUSTED_HEADERS.has(name) ? name : '';
}

/**
 * Client address for rate limits.
 * `headerName` is the TRUST_PROXY_HEADER value. Only that header is read, and
 * only when it is a single IP. Direct clients (and a published port) use the
 * socket, so a spoofed forwarding header is ignored.
 */
export function clientAddress(req, headerName) {
  const trusted = trustProxyHeader(headerName);
  if (trusted) {
    const rawHeader = req.headers[trusted];
    const forwarded = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (typeof forwarded === 'string' && isIp(forwarded.trim())) return forwarded.trim();
  }
  const raw = req.socket && req.socket.remoteAddress;
  if (typeof raw === 'string' && raw.startsWith('::ffff:')) {
    const v4 = raw.slice('::ffff:'.length);
    if (isIp(v4)) return v4;
  }
  return typeof raw === 'string' && raw ? raw : 'unknown';
}

export function createLimiter({ windowMs = 60_000, readLimit = 240, writeLimit = 60, maxKeys = 5000 } = {}) {
  const cap = Number.isInteger(maxKeys) && maxKeys > 0 ? maxKeys : 5000;
  const buckets = new Map();
  return function hit(ip, kind) {
    const now = Date.now();
    const key = kind + '\n' + ip;
    if (!buckets.has(key) && buckets.size >= cap) {
      for (const [existing, bucket] of buckets) {
        if (now - bucket.start >= windowMs) buckets.delete(existing);
      }
      if (buckets.size >= cap) {
        const limit = kind === 'write' ? writeLimit : readLimit;
        return { ok: false, limit, retryAfter: Math.max(1, Math.ceil(windowMs / 1000)) };
      }
    }
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.start >= windowMs) {
      bucket = { start: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    const limit = kind === 'write' ? writeLimit : readLimit;
    const retryAfter = Math.max(1, Math.ceil((bucket.start + windowMs - now) / 1000));
    return {
      ok: bucket.count <= limit,
      limit,
      retryAfter
    };
  };
}
