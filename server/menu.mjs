const MAX_MEALS = 40;
const WEEK_RE = /^(\d{4})-(\d{2})-(\d{2})(?:\s+\([^)]+\))?$/;

const DAY_FILE = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun'
};

function asFileName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (!name || name.length > 300 || name.charAt(0) === '.' || /[\u0000\\/]/.test(name)) return null;
  if (/\.(png|jpe?g)$/i.test(name)) return name;
  return name + '.png';
}

function fileFromMeal(slot, title) {
  if (typeof slot !== 'string' || typeof title !== 'string') return null;
  const cleaned = title.replace(/\.(png|jpe?g)$/i, '').trim();
  if (!slot.trim() || !cleaned || cleaned.length > 200 || /[\u0000\\/]/.test(cleaned)) return null;
  const bl = /^([bl])(\d+)$/i.exec(slot.trim());
  if (bl) return bl[1].toUpperCase() + bl[2] + ' - ' + cleaned + '.png';
  if (/^bonus$/i.test(slot.trim())) return 'Bonus - ' + cleaned + '.png';
  const day = /^(mon|tue|wed|thu|fri|sat|sun)/i.exec(slot.trim());
  if (day) return DAY_FILE[day[1].toLowerCase()] + ' - ' + cleaned + '.png';
  return null;
}

function dedupe(names) {
  const seen = new Set();
  const out = [];
  for (const name of names) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/**
 * Upcoming-week menu posted by the grocery bot.
 * `meals` use the same slots as card file names (B1, L1, Mon–Sun, Bonus).
 * `files` are exact card filenames. An empty menu clears that week.
 */
export function normalizeMenu(body) {
  if (!body || typeof body !== 'object') throw new Error('menu is required');
  const week = body.week;
  if (typeof week !== 'string' || !WEEK_RE.test(week)) throw new Error('week is required');
  const names = [];
  if (Array.isArray(body.files)) {
    for (const item of body.files) {
      const name = asFileName(item);
      if (!name) throw new Error('file name is invalid');
      names.push(name);
    }
  }
  if (Array.isArray(body.meals)) {
    for (const item of body.meals) {
      if (!item || typeof item !== 'object') throw new Error('meal is invalid');
      const title = typeof item.title === 'string' ? item.title : item.name;
      const name = fileFromMeal(item.slot, title);
      if (!name) throw new Error('meal is invalid');
      names.push(name);
    }
  }
  if (!Array.isArray(body.files) && !Array.isArray(body.meals)) throw new Error('meals are required');
  const files = dedupe(names);
  if (files.length > MAX_MEALS) throw new Error('too many meals');
  return { week, files };
}
