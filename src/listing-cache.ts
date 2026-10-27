import { IDB_NAME, IDB_STORE } from './config';
import type { ListingItem } from './types';

export function listingFingerprint(items: ListingItem[]): string {
  return items
    .map((x) => `${x.type}:${x.name}:${x.mtime || ''}`)
    .sort()
    .join('|');
}

interface CachedListing {
  items: ListingItem[];
  fingerprint: string;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
  });
}

export async function getCachedListing(url: string): Promise<CachedListing | null> {
  if (!('indexedDB' in window)) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(url);
      req.onsuccess = () => resolve((req.result as CachedListing) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function setCachedListing(url: string, items: ListingItem[]): Promise<void> {
  if (!('indexedDB' in window)) return;
  const entry: CachedListing = {
    items,
    fingerprint: listingFingerprint(items),
    savedAt: Date.now()
  };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.objectStore(IDB_STORE).put(entry, url);
    });
  } catch {
    /* ignore */
  }
}
