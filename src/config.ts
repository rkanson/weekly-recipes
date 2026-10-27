export const ISO_WEEK_RE = /^(\d{4})-(\d{2})-(\d{2})(?=$|[^\d])/;
export const OLD_WEEK_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})/i;
export const WEEK_RE = {
  test(n: string) {
    return ISO_WEEK_RE.test(n) || OLD_WEEK_RE.test(n);
  }
};
export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const EXCLUDE: Record<string, number> = { app: 1, deals: 1, photos: 1 };
export const PHOTOS_DIR = 'Photos';
export const PHOTO_GROUPS: Record<string, number> = { dinners: 1, breakfasts: 1, lunches: 1, other: 1 };
export const IMAGE_RE = /\.(png|jpe?g)$/i;
export const PREVIEW_RE = /preview|overview/i;
export const SLOT_PREFIX_RE = /^([dbl]\d+|\d+)\s+/i;
export const LABEL_PREFIX_RE = /^[a-z]+\s+-\s+/i;
export const LEGACY_DINNER_RE = /^\d+\s/;

export const GROUPS = [
  { key: 'dinners', title: 'Dinners', test: (n: string) => /^d\d+\s/i.test(n) || LEGACY_DINNER_RE.test(n) },
  { key: 'breakfasts', title: 'Breakfasts', test: (n: string) => /^b\d+\s/i.test(n) },
  { key: 'lunches', title: 'Lunches', test: (n: string) => /^l\d+\s/i.test(n) }
] as const;

export const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const APP = '/app/';
export const ROUTE_RE = /^(\d{4}-\d{2}-\d{2}|today)(?:\/([a-z0-9-]+))?\/?$/;
export const RESUME_KEY = 'recipes.resume.v1';
export const IDB_NAME = 'recipes-viewer';
export const IDB_STORE = 'listings';
