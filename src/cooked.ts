import type { CardItem } from './types';

const COOKED_KEY = 'recipes.cooked.v1';
const PREFS_KEY = 'recipes.prefs.v1';

interface CookedStore {
  /** `${week folder}\0${filename}` */
  keys: Record<string, true>;
}

interface PrefsStore {
  showCooked?: boolean;
}

function cookedKey(week: string, fileName: string): string {
  return week + '\0' + fileName;
}

function loadStore(): CookedStore {
  try {
    const raw = localStorage.getItem(COOKED_KEY);
    if (!raw) return { keys: {} };
    const data = JSON.parse(raw) as CookedStore;
    if (!data || typeof data.keys !== 'object' || !data.keys) return { keys: {} };
    return data;
  } catch {
    return { keys: {} };
  }
}

function saveStore(store: CookedStore): void {
  try {
    localStorage.setItem(COOKED_KEY, JSON.stringify(store));
  } catch {
    /* ignore */
  }
}

let onChange: (() => void) | null = null;

export function setCookedChangeHandler(fn: (() => void) | null): void {
  onChange = fn;
}

function notifyChange(): void {
  onChange?.();
}

export function isCooked(week: string, fileName: string): boolean {
  return !!loadStore().keys[cookedKey(week, fileName)];
}

function isAnyCooked(week: string, fileNames: string[]): boolean {
  return fileNames.some((n) => isCooked(week, n));
}

export function isCookedItem(item: CardItem, week: string): boolean {
  const files = item.dishFiles?.length ? item.dishFiles : [item.name];
  return isAnyCooked(week, files);
}

export function toggleCooked(week: string, fileName: string): boolean {
  return toggleCookedFiles(week, [fileName]);
}

export function toggleCookedFiles(week: string, fileNames: string[]): boolean {
  const store = loadStore();
  const markingCooked = !isAnyCooked(week, fileNames);
  fileNames.forEach((fileName) => {
    const k = cookedKey(week, fileName);
    if (markingCooked) store.keys[k] = true;
    else delete store.keys[k];
  });
  saveStore(store);
  notifyChange();
  return markingCooked;
}

export function hideCookedItem(week: string, item: CardItem): boolean {
  return isCookedItem(item, week) && !loadShowCooked();
}

export function loadShowCooked(): boolean {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw) as PrefsStore;
    return !!data?.showCooked;
  } catch {
    return false;
  }
}

export function saveShowCooked(show: boolean): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ showCooked: show }));
  } catch {
    /* ignore */
  }
  notifyChange();
}

/** Hide cooked cards unless the user turned on “show cooked”. */
export function hideCookedCard(week: string, fileName: string): boolean {
  return isCooked(week, fileName) && !loadShowCooked();
}
