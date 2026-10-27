import { PREVIEW_RE } from './config';
import { cardBaseName } from './photos';
import { slugify } from './routing';

export function prettyName(file: string): string {
  const base = file.replace(/\.[^.]+$/, '');
  if (PREVIEW_RE.test(base)) {
    const cleaned = base.replace(/[-_]+/g, ' ').trim();
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  return cardBaseName(file);
}

export function cardSlug(file: string): string {
  const base = file.replace(/\.[^.]+$/, '');
  let m: RegExpExecArray | null;
  if ((m = /^([dbl]\d+)\s/i.exec(base))) return m[1].toLowerCase();
  if ((m = /^(\d+)\s/i.exec(base))) return 'd' + m[1];
  if (PREVIEW_RE.test(base)) return slugify(base.replace(/^weekly[-_\s]*/i, '')) || 'preview';
  return slugify(cardBaseName(file)) || 'card';
}

export function cardSlugAliases(file: string): string[] {
  const base = file.replace(/\.[^.]+$/, '');
  const m = /^\d+\s+([a-z]+)\s+-/i.exec(base);
  return m ? [slugify(m[1])] : [];
}
