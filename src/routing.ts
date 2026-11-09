import { APP, ISO_WEEK_RE, MENU, ROUTE_RE, UNCOOKED } from './config';
import { current } from './state';
import type { RouteTarget, WeekInfo } from './types';
import { isoDate, mondayIsoForToday, weekDate } from './weeks';

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function weekByName(name: string): WeekInfo | null {
  for (const w of current.weeks) if (w.name === name) return w;
  return null;
}

export function weekByIso(iso: string): WeekInfo | null {
  for (const w of current.weeks) if (w.iso === iso) return w;
  return null;
}

export function weekPath(name: string | null): string | null {
  if (!name) return null;
  const w = weekByName(name);
  return w && w.iso && weekByIso(w.iso) === w ? APP + w.iso : null;
}

export function setUrl(path: string | null, push?: boolean): void {
  if (!path) return;
  try {
    if (window.location.pathname + window.location.hash === path) return;
    if (push) history.pushState({ viewer: true }, '', path);
    else history.replaceState(history.state, '', path);
  } catch {
    /* ignore */
  }
}

export function routeFromUrl(): RouteTarget | null {
  const raw =
    window.location.pathname.indexOf(APP) === 0 ? window.location.pathname.slice(APP.length) : '';
  const h = window.location.hash.replace(/^#/, '');
  let m = ROUTE_RE.exec(raw);
  let w: WeekInfo | null;
  if (m) {
    if (m[1] === UNCOOKED) return { week: '', slug: null, uncooked: true };
    if (m[1] === MENU) return { week: '', slug: null, menu: true };
    const iso = m[1] === 'today' ? mondayIsoForToday() : m[1];
    w = weekByIso(iso);
    return w ? { week: w.name, slug: m[2] || null } : null;
  }
  if (!h) return null;
  let decoded = h;
  try {
    decoded = decodeURIComponent(h);
  } catch {
    return null;
  }
  if ((w = weekByName(decoded))) return { week: w.name, slug: null };
  m = ROUTE_RE.exec(decoded);
  if (m) {
    if (m[1] === UNCOOKED) return { week: '', slug: null, uncooked: true };
    if (m[1] === MENU) return { week: '', slug: null, menu: true };
    const iso = m[1] === 'today' ? mondayIsoForToday() : m[1];
    w = weekByIso(iso);
    return w ? { week: w.name, slug: m[2] || null } : null;
  }
  const isoMatch = ISO_WEEK_RE.exec(decoded);
  if (isoMatch) {
    w = weekByIso(isoMatch[1] + '-' + isoMatch[2] + '-' + isoMatch[3]);
    return w ? { week: w.name, slug: null } : null;
  }
  const legacyIso = isoDate(weekDate(decoded, undefined));
  w = legacyIso ? weekByIso(legacyIso) : null;
  return w ? { week: w.name, slug: null } : null;
}
