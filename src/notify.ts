type Mode = 'off' | 'on' | 'blocked';

const IOS_NOTE =
  'On an iPhone, add Recipes to your Home Screen (iOS 16.4 or later), open it from there, then tap Notify.';
const BLOCKED_NOTE = 'Notifications are blocked for Recipes. Enable them in Settings, then tap Notify again.';
const RETRY_NOTE = "Notifications didn't start. Tap Notify to try again.";
const FAIL_NOTE = "Couldn't turn on notifications. Sign in if Recipes asks you to, then try again.";
const SAVE_NOTE = "Recipes couldn't save this device. Open the app again after you sign in.";
const SERVER_NOTE = "Notifications aren't turned on for this Recipes server.";
const MISSING_NOTE =
  "This browser isn't offering notifications. On an iPhone, remove the icon and add Recipes to the Home Screen again (iOS 16.4 or later).";

function isIos(): boolean {
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function isStandalone(): boolean {
  if (window.matchMedia('(display-mode: standalone)').matches) return true;
  if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function showNote(note: HTMLElement, text: string): void {
  note.textContent = text;
  note.hidden = false;
}

function clearNote(note: HTMLElement): void {
  note.textContent = '';
  note.hidden = true;
}

function render(button: HTMLButtonElement, mode: Mode): void {
  const label = button.querySelector('.btn-label');
  button.hidden = false;
  button.classList.toggle('on', mode === 'on');
  button.setAttribute('aria-pressed', mode === 'on' ? 'true' : 'false');
  if (mode === 'on') {
    if (label) label.textContent = 'Notifying';
    button.setAttribute('aria-label', 'Turn off notifications for new menus');
    button.title = 'Turn off notifications for new menus';
    return;
  }
  if (label) label.textContent = 'Notify';
  if (mode === 'blocked') {
    button.setAttribute('aria-label', 'Notifications are blocked. Enable them in Settings for Recipes.');
    button.title = 'Notifications are blocked. Enable them in Settings for Recipes.';
    return;
  }
  button.setAttribute('aria-label', 'Notify this device when a new weekly menu is posted');
  button.title = 'Notify this device when a new weekly menu is posted';
}

async function loadPublicKey(): Promise<string | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch('/api/push/vapid', { cache: 'no-store', credentials: 'same-origin' });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error('status ' + res.status);
      const data = (await res.json()) as { publicKey?: unknown };
      if (typeof data.publicKey === 'string' && data.publicKey) return data.publicKey;
      return null;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  return null;
}

function registrationReady(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000))
  ]);
}

async function postJson(path: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.ok;
  } catch {
    return false;
  }
}

function subscriptionBody(sub: PushSubscription): { endpoint: string; keys: { p256dh: string; auth: string } } | null {
  const json = sub.toJSON();
  const keys = json.keys;
  if (!json.endpoint || !keys?.p256dh || !keys.auth) return null;
  return { endpoint: json.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

function supportLine(): string {
  let pushOnRegistration = false;
  try {
    pushOnRegistration =
      typeof ServiceWorkerRegistration !== 'undefined' && 'pushManager' in ServiceWorkerRegistration.prototype;
  } catch {
    pushOnRegistration = false;
  }
  return (
    'serviceWorker=' +
    ('serviceWorker' in navigator) +
    ' Notification=' +
    typeof Notification +
    ' PushManager=' +
    typeof PushManager +
    ' registrationPush=' +
    pushOnRegistration +
    ' ios=' +
    isIos() +
    ' standalone=' +
    isStandalone()
  );
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let lastRegisterError: { name: string; message: string } | null = null;
let lastSubscribeError: { name: string; message: string } | null = null;

function errInfo(err: unknown): { name: string; message: string } {
  const value = err as { name?: string; message?: string };
  return {
    name: value && value.name ? String(value.name) : 'Error',
    message: value && value.message ? String(value.message) : String(err)
  };
}

/** Register the worker that controls /app/ now. Do not wait for window load. */
export function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (registrationPromise) return registrationPromise;
  if (!('serviceWorker' in navigator)) {
    lastRegisterError = { name: 'NotSupportedError', message: 'serviceWorker is missing' };
    console.warn('recipes notifications: no service worker. ' + supportLine());
    registrationPromise = Promise.resolve(null);
    return registrationPromise;
  }
  registrationPromise = (async () => {
    try {
      const reg = await navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' });
      lastRegisterError = null;
      console.info('recipes notifications: service worker ' + reg.scope);
      return reg;
    } catch (err) {
      const first = errInfo(err);
      console.warn('recipes notifications: /app/sw.js failed', err);
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        lastRegisterError = null;
        console.info('recipes notifications: service worker ' + reg.scope);
        return reg;
      } catch (err2) {
        const second = errInfo(err2);
        lastRegisterError = {
          name: second.name,
          message: first.name + ': ' + first.message + '; ' + second.name + ': ' + second.message
        };
        console.warn('recipes notifications: service worker registration failed', err2);
        return null;
      }
    }
  })();
  return registrationPromise;
}

async function collectDiag(reason: string) {
  let registrations: { scope: string; script: string; state: string }[] = [];
  let controller = '';
  if ('serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      registrations = regs.map((reg) => {
        const worker = reg.active || reg.waiting || reg.installing;
        return {
          scope: reg.scope,
          script: worker ? worker.scriptURL : '',
          state: worker ? worker.state : 'none'
        };
      });
      controller = navigator.serviceWorker.controller ? navigator.serviceWorker.controller.scriptURL : '';
    } catch (err) {
      if (!lastRegisterError) lastRegisterError = errInfo(err);
    }
  }
  let displayMode = 'unknown';
  for (const mode of ['standalone', 'fullscreen', 'minimal-ui', 'browser']) {
    if (window.matchMedia('(display-mode: ' + mode + ')').matches) {
      displayMode = mode;
      break;
    }
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    reason,
    permission: typeof Notification === 'function' ? Notification.permission : 'missing',
    serviceWorker: 'serviceWorker' in navigator,
    pushManager: typeof PushManager,
    displayMode,
    standalone: nav.standalone === true,
    controller,
    registrations,
    registerError: lastRegisterError,
    subscribeError: lastSubscribeError
  };
}

function showDiag(text: string): void {
  const details = document.getElementById('notify-details');
  const pre = document.getElementById('notify-diag');
  if (details) details.hidden = false;
  if (pre) pre.textContent = text;
}

function postDiag(reason: string): void {
  void collectDiag(reason).then((diag) => {
    showDiag(JSON.stringify(diag, null, 2));
    void postJson('/api/push/diag', diag);
  });
}

function keepNote(button: HTMLButtonElement, note: HTMLElement, text: string): void {
  showNote(note, text);
  button.addEventListener('click', () => showNote(note, text));
}

export function initNotifications(
  button: HTMLButtonElement,
  note: HTMLElement,
  ready: Promise<ServiceWorkerRegistration | null> = registerAppServiceWorker()
): void {
  // WebKit on iPhone does not put PushManager or Notification on window
  // unless this is an installed Home Screen app.
  render(button, 'off');
  console.info('recipes notifications ' + supportLine());
  const keyPromise = loadPublicKey();
  const details = document.getElementById('notify-details');
  const pre = document.getElementById('notify-diag');
  if (details && pre && !details.dataset.bound) {
    details.dataset.bound = '1';
    details.addEventListener('click', () => {
      pre.hidden = !pre.hidden;
    });
  }
  postDiag('load');
  void ready.then(() => {
    postDiag('register');
    if (lastRegisterError && !isIos()) {
      showNote(note, "Couldn't set up notifications: " + lastRegisterError.message);
    }
  });
  void keyPromise.then((key) => {
    if (!key && note.hidden) {
      console.warn('recipes notifications: server has no VAPID key');
      showNote(note, SERVER_NOTE);
    }
  });
  if (isIos() && !isStandalone()) {
    console.warn('recipes notifications: iPhone is not a Home Screen app. ' + supportLine());
    keepNote(button, note, IOS_NOTE);
    return;
  }
  if (typeof Notification !== 'function') {
    console.warn('recipes notifications: Notification is missing. ' + supportLine());
    keepNote(button, note, MISSING_NOTE);
    return;
  }

  let mode: Mode = 'off';
  let busy = false;

  async function turnOff(): Promise<void> {
    const reg = await ready;
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      const ok = await postJson('/api/push/unsubscribe', { endpoint: sub.endpoint });
      if (!ok) {
        showNote(note, FAIL_NOTE);
        return;
      }
      await sub.unsubscribe();
    }
    clearNote(note);
    mode = 'off';
    render(button, mode);
  }

  async function finishTurnOn(permission: NotificationPermission, prior: NotificationPermission): Promise<void> {
    if (permission !== 'granted') {
      let settled = false;
      await Promise.race([
        ready.then(() => {
          settled = true;
        }),
        new Promise((resolve) => setTimeout(resolve, 2000))
      ]);
      if (!settled && !lastRegisterError) {
        lastRegisterError = { name: 'TimeoutError', message: 'service worker registration did not finish' };
      }
      mode = permission === 'denied' && prior === 'denied' && !lastRegisterError ? 'blocked' : 'off';
      render(button, mode);
      if (lastRegisterError) {
        showNote(note, "Couldn't set up notifications: " + lastRegisterError.message);
      } else if (permission === 'denied' && prior === 'denied') {
        showNote(note, BLOCKED_NOTE);
      } else if (permission === 'denied') {
        showNote(
          note,
          "Couldn't set up notifications: permission went from '" + prior + "' to 'denied' without a prompt. Tap Notify to try again."
        );
      } else {
        showNote(note, RETRY_NOTE);
      }
      postDiag('tap');
      return;
    }
    const publicKey = await keyPromise;
    if (!publicKey) {
      console.warn('recipes notifications: server has no VAPID key');
      showNote(note, SERVER_NOTE);
      return;
    }
    const reg = (await ready) || (await registrationReady());
    if (!reg) {
      showNote(note, FAIL_NOTE);
      return;
    }
    try {
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource
        });
      }
      const body = subscriptionBody(sub);
      if (!body) throw new Error('subscription is incomplete');
      const ok = await postJson('/api/push/subscribe', body);
      if (!ok) {
        showNote(note, FAIL_NOTE);
        return;
      }
      clearNote(note);
      mode = 'on';
      render(button, mode);
      postDiag('subscribe');
    } catch (err) {
      lastSubscribeError = errInfo(err);
      showNote(note, "Couldn't set up notifications: " + lastSubscribeError.name + ': ' + lastSubscribeError.message);
      postDiag('subscribe');
    }
  }

  button.addEventListener('click', () => {
    if (busy) return;
    if (mode === 'on') {
      busy = true;
      void turnOff().finally(() => {
        busy = false;
      });
      return;
    }
    // WebKit shows the prompt only when this call is synchronous in the tap.
    // Awaiting the VAPID fetch or serviceWorker.ready first resolves 'denied'
    // with no dialog, and Recipes never appears in Settings.
    const prior = Notification.permission;
    const asked = Notification.requestPermission();
    busy = true;
    void asked.then((permission) => finishTurnOn(permission, prior)).finally(() => {
      busy = false;
    });
  });

  if (Notification.permission !== 'granted') return;

  void ready.then(async (reg) => {
    const active = reg || (await registrationReady());
    const sub = active ? await active.pushManager.getSubscription() : null;
    if (!sub) return;
    const body = subscriptionBody(sub);
    if (!body) return;
    const ok = await postJson('/api/push/subscribe', body);
    mode = 'on';
    render(button, mode);
    if (!ok) showNote(note, SAVE_NOTE);
  });
}
