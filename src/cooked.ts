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
const listeners = new Set<() => void>();
let revision = 0;

export interface PersistSink {
  cooked: (week: string, files: string[], cooked: boolean) => void;
  showCooked: (show: boolean) => void;
}

let sink: PersistSink | null = null;

export function setPersistSink(next: PersistSink | null): void {
  sink = next;
}

export function cookedRevision(): number {
  return revision;
}

export function setCookedChangeHandler(fn: (() => void) | null): void {
  onChange = fn;
}

function notifyChange(): void {
  onChange?.();
  listeners.forEach((fn) => fn());
}

export function onCookedChange(fn: () => void): void {
  listeners.add(fn);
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

export function exportCooked(): { week: string; file: string }[] {
  return Object.keys(loadStore().keys).map((key) => {
    const split = key.indexOf('\0');
    return { week: key.slice(0, split), file: key.slice(split + 1) };
  });
}

export function importCooked(rows: { week: string; file: string }[]): void {
  const keys: Record<string, true> = {};
  rows.forEach((row) => {
    if (row && row.week && row.file) keys[cookedKey(row.week, row.file)] = true;
  });
  saveStore({ keys });
  notifyChange();
}

export function importShowCooked(show: boolean): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ showCooked: show }));
  } catch {
    /* ignore */
  }
  notifyChange();
}

export function toggleCookedFiles(week: string, fileNames: string[]): boolean {
  const store = loadStore();
  const markingCooked = !isAnyCooked(week, fileNames);
  revision++;
  fileNames.forEach((fileName) => {
    const k = cookedKey(week, fileName);
    if (markingCooked) store.keys[k] = true;
    else delete store.keys[k];
  });
  saveStore(store);
  sink?.cooked(week, fileNames, markingCooked);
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
  revision++;
  importShowCooked(show);
  sink?.showCooked(show);
}

/** Hide cooked cards unless the user turned on “show cooked”. */
export function hideCookedCard(week: string, fileName: string): boolean {
  return isCooked(week, fileName) && !loadShowCooked();
}
