import { BONUS_PREFIX_RE, PREVIEW_RE } from './config';
import { cardBaseName } from './photos';
import { slugify } from './routing';

const WEEKDAY_SLUG_RE =
  /^(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?=\s|$|\s+-)/i;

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
  if ((m = WEEKDAY_SLUG_RE.exec(base))) {
    const day = m[1].toLowerCase().slice(0, 3);
    const rest = slugify(cardBaseName(file));
    return rest && rest !== 'card' ? day + '-' + rest : day;
  }
  if (BONUS_PREFIX_RE.test(base)) {
    const rest = slugify(cardBaseName(file));
    return rest ? 'bonus-' + rest : 'bonus';
  }
  if (PREVIEW_RE.test(base)) return slugify(base.replace(/^weekly[-_\s]*/i, '')) || 'preview';
  return slugify(cardBaseName(file)) || 'card';
}

export function cardSlugAliases(file: string): string[] {
  const base = file.replace(/\.[^.]+$/, '');
  const aliases: string[] = [];
  const legacy = /^\d+\s+([a-z]+)\s+-/i.exec(base);
  if (legacy) aliases.push(slugify(legacy[1]));
  const day = WEEKDAY_SLUG_RE.exec(base);
  if (day) {
    const short = day[1].toLowerCase().slice(0, 3);
    if (aliases.indexOf(short) < 0) aliases.push(short);
    const full = slugify(day[1]);
    if (full && aliases.indexOf(full) < 0) aliases.push(full);
  }
  return aliases;
}
