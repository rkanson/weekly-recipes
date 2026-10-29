import { BONUS_PREFIX_RE, collator, IMAGE_RE, LABEL_PREFIX_RE, PHOTOS_DIR, SLOT_PREFIX_RE } from './config';
import { dirUrl, fileUrl, getListing } from './listing';

function normDish(s: string): string {
  return s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

const WEEKDAY_CAPTION_RE =
  /^(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(\s+-\s+|\s+)/i;

export function cardBaseName(file: string): string {
  return file
    .replace(/\.[^.]+$/, '')
    .replace(SLOT_PREFIX_RE, '')
    .replace(BONUS_PREFIX_RE, '')
    .replace(WEEKDAY_CAPTION_RE, '')
    .replace(LABEL_PREFIX_RE, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .trim();
}

export function cardDish(file: string): string {
  return cardBaseName(file);
}

interface PhotoEntry {
  name: string;
  key: string;
  mtime?: string;
}

const photos: { list: PhotoEntry[]; promise: Promise<void> | null } = { list: [], promise: null };
let onPhotosChange: (() => void) | null = null;

export function setPhotosChangeHandler(fn: (() => void) | null): void {
  onPhotosChange = fn;
}

function entriesFrom(items: { type: string; name: string; mtime?: string }[]): PhotoEntry[] {
  return items
    .filter((x) => x.type === 'file' && IMAGE_RE.test(x.name) && x.name.charAt(0) !== '.')
    .map((x) => ({
      name: x.name,
      key: normDish(x.name.replace(/\.[^.]+$/, '')),
      mtime: x.mtime
    }));
}

export function loadPhotos(hasDir: boolean): Promise<void> {
  if (!hasDir) {
    photos.list = [];
    photos.promise = Promise.resolve();
    return photos.promise;
  }
  let settled = false;
  photos.promise = new Promise<void>((resolve) => {
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    getListing(dirUrl(PHOTOS_DIR), (items) => {
      photos.list = entriesFrom(items);
      onPhotosChange?.();
      finish();
    })
      .catch(() => {
        photos.list = [];
        finish();
      });
  });
  return photos.promise;
}

export function photoFor(file: string): string | null {
  const d = normDish(cardDish(file));
  if (!d) return null;
  let best: PhotoEntry | null = null;
  let bestRank = 9;
  for (const ph of photos.list) {
    const k = ph.key;
    let rank = 9;
    if (k === d) rank = 0;
    else if (k.indexOf(d + ' ') === 0) rank = 1;
    else if ((' ' + k + ' ').indexOf(' ' + d + ' ') >= 0) rank = 2;
    if (
      rank < bestRank ||
      (rank === bestRank &&
        rank < 9 &&
        best &&
        (k.length < best.key.length ||
          (k.length === best.key.length && collator.compare(ph.name, best.name) < 0)))
    ) {
      best = ph;
      bestRank = rank;
    }
  }
  return best ? fileUrl(PHOTOS_DIR, best.name, best.mtime) : null;
}
