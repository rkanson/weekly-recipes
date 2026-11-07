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

/** Menu entries that do not already have a recipe card image for the same dish. */
export function uncoveredMenuFiles(imageFiles: string[], menuFiles: string[]): string[] {
  const covered = new Set(imageFiles.map((name) => cardBaseName(name).toLowerCase()));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of menuFiles) {
    const key = cardBaseName(name).toLowerCase();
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
