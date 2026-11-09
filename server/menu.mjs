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

/** Dish name, plus a side line from "with", "over", or a long title's trailing " & ". */
export function splitMealTitle(title) {
  const cleaned = String(title || '').replace(/\.(png|jpe?g)$/i, '').trim();
  const lead = /^(.*?)\s+((?:with|over)\s+.+)$/i.exec(cleaned);
  if (lead && lead[1].trim()) return { dish: lead[1].trim(), detail: lead[2].trim() };
  const amp = /^(.*\S)\s+&\s+(\S.*)$/.exec(cleaned);
  if (amp && amp[1].trim().split(/\s+/).length >= 4) return { dish: amp[1].trim(), detail: '& ' + amp[2].trim() };
  return { dish: cleaned, detail: '' };
}

function cleanDetail(raw) {
  if (typeof raw !== 'string') return '';
  const detail = raw.trim();
  if (!detail || detail.length > 200 || /[\u0000\\/]/.test(detail)) return null;
  return detail;
}

function fileFromMeal(slot, title, explicitDetail) {
  if (typeof slot !== 'string' || typeof title !== 'string') return null;
  let dish = '';
  let detail = '';
  if (typeof explicitDetail === 'string' && explicitDetail.trim()) {
    const explicit = cleanDetail(explicitDetail);
    if (explicit == null) return null;
    dish = title.replace(/\.(png|jpe?g)$/i, '').trim();
    detail = explicit;
  } else {
    const parts = splitMealTitle(title);
    dish = parts.dish;
    detail = parts.detail;
  }
  if (!slot.trim() || !dish || dish.length > 200 || /[\u0000\\/]/.test(dish)) return null;
  const bl = /^([bl])(\d+)$/i.exec(slot.trim());
  let name = null;
  if (bl) name = bl[1].toUpperCase() + bl[2] + ' - ' + dish + '.png';
  else if (/^bonus$/i.test(slot.trim())) name = 'Bonus - ' + dish + '.png';
  else {
    const day = /^(mon|tue|wed|thu|fri|sat|sun)/i.exec(slot.trim());
    if (day) name = DAY_FILE[day[1].toLowerCase()] + ' - ' + dish + '.png';
  }
  if (!name) return null;
  return { name, detail };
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
  const details = {};
  const seen = new Set();
  const add = (name, detail) => {
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      names.push(name);
    }
    const stored = names.find((file) => file.toLowerCase() === key);
    if (detail && stored && !details[stored]) details[stored] = detail;
  };
  if (Array.isArray(body.files)) {
    for (const item of body.files) {
      const name = asFileName(item);
      if (!name) throw new Error('file name is invalid');
      add(name, '');
    }
  }
  if (Array.isArray(body.meals)) {
    for (const item of body.meals) {
      if (!item || typeof item !== 'object') throw new Error('meal is invalid');
      const title = typeof item.title === 'string' ? item.title : item.name;
      const meal = fileFromMeal(item.slot, title, item.detail);
      if (!meal) throw new Error('meal is invalid');
      add(meal.name, meal.detail);
    }
  }
  if (!Array.isArray(body.files) && !Array.isArray(body.meals)) throw new Error('meals are required');
  const files = names;
  if (files.length > MAX_MEALS) throw new Error('too many meals');
  const menu = { week, files };
  if (Object.keys(details).length) menu.details = details;
  return menu;
}
