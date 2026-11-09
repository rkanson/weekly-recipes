import { IMAGE_RE, PREVIEW_RE } from './config';
import { cardBaseName } from './photos';
import type { ListingItem, MenuWeek } from './types';

export function recipeImageNames(items: ListingItem[]): string[] {
  return items
    .filter(
      (x) =>
        x.type === 'file' &&
        IMAGE_RE.test(x.name) &&
        x.name.charAt(0) !== '.' &&
        !PREVIEW_RE.test(x.name)
    )
    .map((x) => x.name);
}

/** Dish name, plus a side line from "with", "over", or a long name's trailing " & ". */
export function splitMealTitle(title: string): { dish: string; detail: string } {
  const cleaned = title.replace(/\.(png|jpe?g)$/i, '').trim();
  const lead = /^(.*?)\s+((?:with|over)\s+.+)$/i.exec(cleaned);
  if (lead && lead[1].trim()) return { dish: lead[1].trim(), detail: lead[2].trim() };
  const amp = /^(.*\S)\s+&\s+(\S.*)$/.exec(cleaned);
  if (amp && amp[1].trim().split(/\s+/).length >= 4) return { dish: amp[1].trim(), detail: '& ' + amp[2].trim() };
  return { dish: cleaned, detail: '' };
}

export function dishIdentity(file: string): string {
  return splitMealTitle(cardBaseName(file)).dish.toLowerCase();
}

/** Menu line: the dish, and the side when the post included one. */
export function mealCopy(file: string, week: string, menus: MenuWeek[]): { name: string; detail: string } {
  const base = cardBaseName(file);
  const want = dishIdentity(file);
  for (const menu of menus) {
    if (menu.week !== week || !menu.details) continue;
    if (menu.details[file]) return { name: splitMealTitle(base).dish, detail: menu.details[file] };
    for (const [name, detail] of Object.entries(menu.details)) {
      if (detail && dishIdentity(name) === want) return { name: splitMealTitle(base).dish, detail };
    }
  }
  const split = splitMealTitle(base);
  return { name: split.dish, detail: split.detail };
}

/** Menu entries that do not already have a recipe card image for the same dish. */
export function uncoveredMenuFiles(imageFiles: string[], menuFiles: string[]): string[] {
  const covered = new Set(imageFiles.map((name) => dishIdentity(name)));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of menuFiles) {
    const key = dishIdentity(name);
    if (!key || covered.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function menuFilesFor(week: string, menus: MenuWeek[]): string[] {
  for (const menu of menus) if (menu.week === week) return menu.files;
  return [];
}

/** Card image whose dish name matches a posted menu file, when the picture is already in the folder. */
export function imageForMenuFile(menuFile: string, imageFiles: string[]): string | null {
  const key = dishIdentity(menuFile);
  if (!key) return null;
  for (const name of imageFiles) {
    if (dishIdentity(name) === key) return name;
  }
  return null;
}
