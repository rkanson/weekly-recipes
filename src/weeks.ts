import { ISO_WEEK_RE, MONTHS, OLD_WEEK_RE, WEEK_RE, EXCLUDE, collator } from './config';
import type { WeekInfo } from './types';

export function pad(n: number): string {
  return (n < 10 ? '0' : '') + n;
}

export function isoDate(t: number | null | undefined): string | null {
  if (t == null || isNaN(t)) return null;
  const d = new Date(t);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

export function weekDate(name: string, mtime?: string): number | null {
  const iso = ISO_WEEK_RE.exec(name);
  if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]).getTime();
  const m = OLD_WEEK_RE.exec(name);
  if (!m) return null;
  const mon = MONTHS.indexOf(m[1].toLowerCase().slice(0, 3));
  const day = parseInt(m[2], 10);
  let ref = Date.parse(mtime || '');
  if (isNaN(ref)) ref = Date.now();
  const y = new Date(ref).getFullYear();
  let best: number | null = null;
  for (let dy = -1; dy <= 1; dy++) {
    const t = new Date(y + dy, mon, day).getTime();
    if (best === null || Math.abs(t - ref) < Math.abs(best - ref)) best = t;
  }
  return best;
}

export function mondayIsoForToday(): string {
  const today = new Date();
  const day = today.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const m = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diff);
  return isoDate(m.getTime())!;
}

function compareWeeks(a: WeekInfo, b: WeekInfo): number {
  return (
    b.date - a.date ||
    (b.dated ? 1 : 0) - (a.dated ? 1 : 0) ||
    b.mtime - a.mtime ||
    collator.compare(b.name, a.name)
  );
}

export function weekInfoFromName(name: string, mtime?: string): WeekInfo | null {
  if (!WEEK_RE.test(name)) return null;
  const mt = Date.parse(mtime || '');
  const date = weekDate(name, mtime);
  return {
    name,
    date: date ?? 0,
    iso: isoDate(date),
    dated: ISO_WEEK_RE.test(name),
    mtime: isNaN(mt) ? 0 : mt
  };
}

export function parseWeeksFromListing(
  items: { type: string; name: string; mtime?: string }[]
): WeekInfo[] {
  return items
    .filter((x) => x.type === 'directory' && !EXCLUDE[x.name.toLowerCase()] && WEEK_RE.test(x.name))
    .map((x) => weekInfoFromName(x.name, x.mtime))
    .filter((w): w is WeekInfo => !!w)
    .sort(compareWeeks);
}

/** Add posted menus whose week folder is not on disk yet, newest first. */
export function mergeMenuWeeks(weeks: WeekInfo[], menus: { week: string; files: string[] }[]): WeekInfo[] {
  const seen = new Set(weeks.map((w) => w.name));
  const extra: WeekInfo[] = [];
  for (const menu of menus) {
    if (!menu.files.length || seen.has(menu.week)) continue;
    const info = weekInfoFromName(menu.week);
    if (!info) continue;
    seen.add(menu.week);
    extra.push(info);
  }
  if (!extra.length) return weeks;
  return weeks.concat(extra).sort(compareWeeks);
}

export function weekLabel(w: WeekInfo): string {
  const m = /^\d{4}-\d{2}-\d{2}\s*\((.+)\)\s*$/.exec(w.name);
  if (m) return m[1];
  if (w.iso) {
    const d = new Date(w.iso + 'T12:00:00');
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    }
  }
  return w.name;
}

export function defaultWeekIndex(weeks: WeekInfo[]): number {
  const today = Date.now();
  for (let i = 0; i < weeks.length; i++) {
    const iso = weeks[i].iso;
    if (!iso) continue;
    const p = iso.split('-');
    const start = new Date(+p[0], +p[1] - 1, +p[2]).getTime();
    if (today >= start && today < start + 7 * 86400000) return i;
  }
  return 0;
}
