import { readdirSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import webpush from 'web-push';
import { setMenu } from './db.mjs';
import { normalizeMenu } from './menu.mjs';

/**
 * Web Push for a new weekly menu.
 *
 * A week is announced at most once. The announced_menu table is that record,
 * so a restart or a Drive re-sync does not send a duplicate. The first boot
 * with VAPID keys records weeks that already exist and does not notify.
 */

const WEEK_DIR_RE = /^(\d{4})-(\d{2})-(\d{2})(?:\s+\([^)]+\))?$/;
const IMAGE_RE = /\.(png|jpe?g)$/i;
const PREVIEW_RE = /preview|overview/i;
const BOOT_KEY = 'pushBootstrapped';
const MAX_ENDPOINT = 4096;

export function menuNotification(week) {
  const named = /^\d{4}-\d{2}-\d{2}\s*\((.+)\)\s*$/.exec(week);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(week);
  const title = named ? named[1].trim() : week;
  const date = iso ? iso[1] + '-' + iso[2] + '-' + iso[3] : '';
  const tag = date ? 'menu-' + date : 'menu';
  return {
    title,
    body: 'New weekly menu',
    url: date ? '/app/' + date : '/app/menu',
    tag
  };
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function validSubject(subject) {
  if (typeof subject !== 'string' || !subject) return false;
  try {
    const url = new URL(subject);
    return url.protocol === 'https:' || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function pushHostAllowed(host) {
  const name = host.toLowerCase();
  if (name === 'web.push.apple.com' || name.endsWith('.push.apple.com')) return true;
  if (name === 'fcm.googleapis.com') return true;
  if (name === 'updates.push.services.mozilla.com') return true;
  if (name === 'notify.windows.com' || name.endsWith('.notify.windows.com')) return true;
  return false;
}

/** https endpoints on the browser push services only. IP hosts and other names are rejected. */
export function endpointAllowed(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT) return false;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol !== 'https:') return false;
  if (pushHostAllowed(url.hostname)) return true;
  // The integration test posts to a loopback catcher. Production images set NODE_ENV=production.
  return process.env.NODE_ENV === 'test' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
}

function validKey(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max && /^[A-Za-z0-9_-]+$/.test(value);
}

/** True when `candidate` resolves inside `root`. Symlinks that escape the mirror are rejected. */
export function isInside(root, candidate) {
  let rootReal;
  let candidateReal;
  try {
    rootReal = realpathSync(root);
    candidateReal = realpathSync(candidate);
  } catch {
    return false;
  }
  if (candidateReal === rootReal) return true;
  const prefix = rootReal.endsWith(sep) ? rootReal : rootReal + sep;
  return candidateReal.startsWith(prefix);
}

/** Week folders that already contain a recipe image. `skip` avoids re-reading announced weeks. */
export function listReadyWeeks(root, skip) {
  if (!root) return [];
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const weeks = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (!WEEK_DIR_RE.test(entry.name)) continue;
    if (skip && skip.has(entry.name)) continue;
    const dir = join(root, entry.name);
    let isDir = entry.isDirectory();
    if (!isDir && entry.isSymbolicLink()) {
      try {
        isDir = statSync(dir).isDirectory();
      } catch {
        isDir = false;
      }
    }
    if (!isDir) continue;
    if (!isInside(root, dir)) continue;
    if (hasRecipeImage(dir)) weeks.push(entry.name);
  }
  return weeks;
}

function hasRecipeImage(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (!entry.isFile()) continue;
    if (PREVIEW_RE.test(entry.name)) continue;
    if (IMAGE_RE.test(entry.name)) return true;
  }
  return false;
}

function bootstrapped(db) {
  return !!db.prepare('SELECT value FROM pref WHERE key = ?').get(BOOT_KEY);
}

function announcedWeeks(db) {
  return new Set(db.prepare('SELECT week FROM announced_menu').all().map((row) => row.week));
}

export function createPush(config = {}) {
  const publicKey = config.publicKey ?? process.env.VAPID_PUBLIC_KEY ?? '';
  const privateKey = config.privateKey ?? process.env.VAPID_PRIVATE_KEY ?? '';
  const subject = config.subject ?? process.env.VAPID_SUBJECT ?? '';
  let configured = false;
  let sender = null;
  if (publicKey && privateKey && subject && !validSubject(subject) && !config.sendNotification) {
    console.error('menu push disabled: VAPID_SUBJECT must be an https: or mailto: URL');
  } else if (publicKey && privateKey && validSubject(subject)) {
    if (config.sendNotification) {
      configured = true;
      sender = config.sendNotification;
    } else {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        configured = true;
        sender = (subscription, payload, topic) =>
          webpush.sendNotification(subscription, payload, {
            TTL: 24 * 60 * 60,
            contentEncoding: 'aes128gcm',
            urgency: 'normal',
            topic,
            timeout: 10000
          });
      } catch (err) {
        console.error('menu push disabled: ' + (err instanceof Error ? err.message : 'invalid VAPID keys'));
      }
    }
  } else if ((publicKey || privateKey) && !config.sendNotification) {
    console.error('menu push disabled: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT');
  }

  function claim(db, week) {
    if (!configured) return false;
    if (!bootstrapped(db)) return false;
    const result = db
      .prepare('INSERT INTO announced_menu (week, announced_at) VALUES (?, ?) ON CONFLICT(week) DO NOTHING')
      .run(week, new Date().toISOString());
    return Number(result.changes) === 1;
  }

  /** Record every menu and week folder that already exists. Sends nothing. */
  function baseline(db, root) {
    if (!configured || bootstrapped(db)) return false;
    const weeks = new Set();
    for (const row of db.prepare('SELECT week, files FROM menu').all()) {
      try {
        const parsed = JSON.parse(row.files);
        const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.files) ? parsed.files : [];
        if (list.length) weeks.add(row.week);
      } catch {
        /* skip a corrupt row */
      }
    }
    for (const week of listReadyWeeks(root || '')) weeks.add(week);
    const insert = db.prepare(
      'INSERT INTO announced_menu (week, announced_at) VALUES (?, ?) ON CONFLICT(week) DO NOTHING'
    );
    const stamp = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const week of weeks) insert.run(week, stamp);
      db.prepare(
        'INSERT INTO pref (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      ).run(BOOT_KEY, '1');
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    console.log('menu push baseline recorded ' + weeks.size + ' existing week(s) without notifying');
    return true;
  }

  async function sendWeek(db, week) {
    if (!configured || !sender) return 0;
    const note = menuNotification(week);
    const payload = JSON.stringify(note);
    const subs = db.prepare('SELECT endpoint, p256dh, auth FROM push_subscription').all();
    let delivered = 0;
    await Promise.all(
      subs.map(async (row) => {
        if (!endpointAllowed(row.endpoint)) {
          db.prepare('DELETE FROM push_subscription WHERE endpoint = ?').run(row.endpoint);
          console.log('removed push subscription for a disallowed host');
          return;
        }
        const subscription = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
        try {
          await sender(subscription, payload, note.tag);
          delivered += 1;
        } catch (err) {
          const code = err && (err.statusCode || err.status);
          if (code === 404 || code === 410) {
            db.prepare('DELETE FROM push_subscription WHERE endpoint = ?').run(row.endpoint);
            console.log('removed expired push subscription (' + code + ')');
          } else {
            const detail = err instanceof Error ? err.message.split('\n')[0] : 'error';
            console.error('push failed (' + (code || detail.replace(/https?:\/\/\S+/g, 'endpoint')) + ')');
          }
        }
      })
    );
    console.log('menu ' + note.title + ' announced to ' + delivered + ' of ' + subs.length + ' device(s)');
    return delivered;
  }

  async function scan(db, root) {
    if (!configured || !root) return [];
    const fresh = listReadyWeeks(root, announcedWeeks(db));
    const announced = [];
    for (const week of fresh) {
      if (!claim(db, week)) continue;
      announced.push(week);
      await sendWeek(db, week);
    }
    return announced;
  }

  const maxSubscriptions = Number.isInteger(config.maxSubscriptions) ? config.maxSubscriptions : 40;

  function addSubscription(db, body) {
    if (!configured) throw httpError(503, 'push is not configured');
    const endpoint = body && body.endpoint;
    const keys = body && body.keys;
    if (!endpointAllowed(endpoint)) throw httpError(400, 'endpoint is invalid');
    if (!keys || !validKey(keys.p256dh, 200) || !validKey(keys.auth, 100)) {
      throw httpError(400, 'subscription keys are invalid');
    }
    const existing = db.prepare('SELECT 1 AS ok FROM push_subscription WHERE endpoint = ?').get(endpoint);
    if (!existing) {
      const count = db.prepare('SELECT COUNT(*) AS n FROM push_subscription').get();
      if (count && count.n >= maxSubscriptions) throw httpError(429, 'too many subscriptions');
    }
    const stamp = new Date().toISOString();
    db.prepare(
      `INSERT INTO push_subscription (endpoint, p256dh, auth, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         updated_at = excluded.updated_at`
    ).run(endpoint, keys.p256dh, keys.auth, stamp, stamp);
  }

  function removeSubscription(db, endpoint) {
    if (typeof endpoint !== 'string' || !endpoint) throw httpError(400, 'endpoint is required');
    db.prepare('DELETE FROM push_subscription WHERE endpoint = ?').run(endpoint);
  }

  return {
    configured,
    publicKey: configured ? publicKey : '',
    claim,
    baseline,
    sendWeek,
    scan,
    addSubscription,
    removeSubscription
  };
}

function clip(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function diagError(value) {
  if (!value || typeof value !== 'object') return null;
  const name = clip(value.name, 60);
  const message = clip(value.message, 300);
  if (!name && !message) return null;
  return { name: name || 'Error', message };
}

/** One stdout line. Drops anything that is not a diagnostic field. */
export function pushDiagLine(body, ua) {
  const src = body && typeof body === 'object' ? body : {};
  const registrations = Array.isArray(src.registrations)
    ? src.registrations.slice(0, 5).map((row) => ({
        scope: clip(row && row.scope, 200),
        script: clip(row && row.script, 200),
        state: clip(row && row.state, 40)
      }))
    : [];
  return JSON.stringify({
    permission: clip(src.permission, 20) || 'missing',
    serviceWorker: src.serviceWorker === true,
    pushManager: clip(src.pushManager, 40),
    displayMode: clip(src.displayMode, 40),
    standalone: src.standalone === true,
    controller: clip(src.controller, 200),
    registrations,
    registerError: diagError(src.registerError),
    subscribeError: diagError(src.subscribeError),
    reason: clip(src.reason, 80),
    ua: clip(ua, 180)
  });
}

/** Save a posted menu, then notify if this week has not been announced. */
export async function publishMenu(db, body, push) {
  const menu = normalizeMenu(body);
  const state = setMenu(db, body);
  if (menu.files.length && push && push.claim(db, menu.week)) {
    await push.sendWeek(db, menu.week);
  }
  return state;
}
