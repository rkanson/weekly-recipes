import { getCachedListing, listingFingerprint, setCachedListing } from './listing-cache';
import type { ListingItem } from './types';

const BASE = new URL('/', window.location.href);

export function dirUrl(folder: string | null): URL {
  return folder ? new URL(encodeURIComponent(folder), BASE) : new URL('/?list=1', BASE);
}

/** Stable cache-bust token from listing mtime (JSON autoindex). */
export function imageVersionToken(mtime?: string): string | undefined {
  if (!mtime) return undefined;
  const t = Date.parse(mtime);
  return Number.isNaN(t) ? undefined : String(t);
}

export function fileUrl(folder: string, name: string, mtime?: string): string {
  const url = new URL(encodeURIComponent(folder) + '/' + encodeURIComponent(name), BASE);
  const v = imageVersionToken(mtime);
  if (v) url.searchParams.set('v', v);
  return url.href;
}

async function fetchListing(url: URL): Promise<ListingItem[]> {
  const r = await fetch(url.href, {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' }
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const data = await r.json();
  if (!Array.isArray(data)) throw new Error('Unexpected listing');
  return data.filter((x): x is ListingItem => x && typeof x.name === 'string');
}

export type ListingUpdateReason = 'cache' | 'network';

export async function getListing(
  url: URL,
  onUpdate?: (items: ListingItem[], reason: ListingUpdateReason) => void
): Promise<ListingItem[]> {
  const key = url.href;
  const cached = await getCachedListing(key);
  if (cached) onUpdate?.(cached.items, 'cache');
  try {
    const fresh = await fetchListing(url);
    if (!cached || listingFingerprint(fresh) !== cached.fingerprint) {
      await setCachedListing(key, fresh);
      onUpdate?.(fresh, 'network');
    }
    return fresh;
  } catch (err) {
    if (cached) return cached.items;
    throw err;
  }
}
