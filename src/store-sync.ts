import {
  cookedRevision,
  exportCooked,
  importCooked,
  importShowCooked,
  loadShowCooked,
  setPersistSink
} from './cooked';

const PENDING_KEY = 'recipes.persist.pending.v1';
const SHARED_KEY = 'recipes.cooked.shared.v1';
const POLL_MS = 2500;

type Status = 'ready' | 'offline' | 'unsupported';
type FetchStatus = 'offline' | 'unsupported';

interface CookedRow {
  week: string;
  file: string;
}

interface RemoteState {
  cooked: CookedRow[];
  showCooked: boolean | null;
}

type PendingOp =
  | { type: 'cooked'; week: string; files: string[]; cooked: boolean }
  | { type: 'prefs'; showCooked: boolean };

function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function loadPending(): PendingOp[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw) as PendingOp[];
    return Array.isArray(data) ? data.slice(-100) : [];
  } catch {
    return [];
  }
}

function savePending(ops: PendingOp[]): void {
  try {
    if (!ops.length) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, JSON.stringify(ops.slice(-100)));
  } catch {
    /* ignore */
  }
}

function queue(op: PendingOp): void {
  savePending(loadPending().concat(op));
}

async function request(path: string, method: string, body?: unknown): Promise<Response | 'offline'> {
  try {
    return await fetch(path, {
      method,
      cache: 'no-store',
      headers: body == null ? undefined : { 'Content-Type': 'application/json' },
      body: body == null ? undefined : JSON.stringify(body),
      signal: timeoutSignal(2000)
    });
  } catch {
    return 'offline';
  }
}

async function readState(): Promise<RemoteState | FetchStatus> {
  const res = await request('/api/state', 'GET');
  if (res === 'offline') return 'offline';
  if (res.status === 404) return 'unsupported';
  if (!res.ok) return 'offline';
  try {
    const data = (await res.json()) as Partial<RemoteState>;
    const cooked = Array.isArray(data.cooked)
      ? data.cooked.filter((row) => row && typeof row.week === 'string' && typeof row.file === 'string')
      : [];
    return {
      cooked,
      showCooked: typeof data.showCooked === 'boolean' ? data.showCooked : null
    };
  } catch {
    return 'offline';
  }
}

async function sendOp(op: PendingOp): Promise<'ok' | 'unsupported' | 'offline'> {
  const res =
    op.type === 'cooked'
      ? await request('/api/cooked', 'PUT', { week: op.week, files: op.files, cooked: op.cooked })
      : await request('/api/prefs', 'PUT', { showCooked: op.showCooked });
  if (res === 'offline') return 'offline';
  if (res.status === 404) return 'unsupported';
  if (!res.ok) return 'offline';
  return 'ok';
}

async function flushPending(): Promise<boolean> {
  const pending = loadPending();
  if (!pending.length) return true;
  const left: PendingOp[] = [];
  for (let i = 0; i < pending.length; i++) {
    const result = await sendOp(pending[i]);
    if (result === 'unsupported') {
      savePending([]);
      return true;
    }
    if (result !== 'ok') {
      savePending(left.concat(pending.slice(i)));
      return false;
    }
  }
  savePending([]);
  return true;
}

function applyState(state: RemoteState): boolean {
  const local = exportCooked();
  const sameCooked =
    local.length === state.cooked.length &&
    state.cooked.every((row) => local.some((item) => item.week === row.week && item.file === row.file));
  const show = typeof state.showCooked === 'boolean' ? state.showCooked : loadShowCooked();
  const sameShow = show === loadShowCooked();
  if (sameCooked && sameShow) return false;
  if (!sameCooked) importCooked(state.cooked);
  if (typeof state.showCooked === 'boolean' && !sameShow) importShowCooked(state.showCooked);
  return true;
}

let unsupported = false;
let syncing = false;

async function publishLocalCooked(): Promise<RemoteState | 'offline' | null> {
  try {
    if (localStorage.getItem(SHARED_KEY) === '1') return null;
  } catch {
    return null;
  }
  const res = await request('/api/cooked/union', 'POST', { cooked: exportCooked() });
  if (res === 'offline') return 'offline';
  if (res.status === 404) return null;
  if (!res.ok) return 'offline';
  try {
    localStorage.setItem(SHARED_KEY, '1');
  } catch {
    /* still apply the shared list */
  }
  try {
    const data = (await res.json()) as Partial<RemoteState>;
    const cooked = Array.isArray(data.cooked)
      ? data.cooked.filter((row) => row && typeof row.week === 'string' && typeof row.file === 'string')
      : [];
    return {
      cooked,
      showCooked: typeof data.showCooked === 'boolean' ? data.showCooked : null
    };
  } catch {
    return 'offline';
  }
}

async function syncOnce(onApplied?: () => void): Promise<Status> {
  if (unsupported || syncing) return unsupported ? 'unsupported' : 'ready';
  syncing = true;
  try {
    const gen = cookedRevision();
    const first = await readState();
    if (first === 'unsupported') {
      unsupported = true;
      savePending([]);
      return 'unsupported';
    }
    if (first === 'offline') return 'offline';
    if (cookedRevision() !== gen) return 'ready';
    const flushed = await flushPending();
    if (!flushed || cookedRevision() !== gen) return 'offline';
    let state = first;
    const published = await publishLocalCooked();
    if (published === 'offline') return 'offline';
    if (published) state = published;
    else {
      const again = await readState();
      if (again === 'offline' || again === 'unsupported') return again;
      state = again;
    }
    if (cookedRevision() !== gen) return 'ready';
    if (applyState(state)) onApplied?.();
    return 'ready';
  } finally {
    syncing = false;
  }
}

function watchSharedCooked(onApplied?: () => void): void {
  const tick = () => {
    if (unsupported || document.visibilityState === 'hidden') return;
    void syncOnce(onApplied);
  };
  document.addEventListener('visibilitychange', tick);
  window.setInterval(tick, POLL_MS);
}

export function initStoreSync(opts?: { onApplied?: () => void }): Promise<void> {
  setPersistSink({
    cooked: (week, files, cooked) => {
      void sendOp({ type: 'cooked', week, files, cooked }).then((result) => {
        if (result === 'offline') queue({ type: 'cooked', week, files, cooked });
      });
    },
    showCooked: (show) => {
      void sendOp({ type: 'prefs', showCooked: show }).then((result) => {
        if (result === 'offline') queue({ type: 'prefs', showCooked: show });
      });
    }
  });
  return syncOnce(opts?.onApplied).then((status) => {
    if (status !== 'unsupported') watchSharedCooked(opts?.onApplied);
    if (status === 'offline') {
      window.setTimeout(() => {
        void syncOnce(opts?.onApplied);
      }, 3000);
    }
  });
}
