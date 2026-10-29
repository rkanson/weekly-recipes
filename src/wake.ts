const WAKE_SRC = '/app/wake.mp4';

function paint(buttons: HTMLButtonElement[], on: boolean): void {
  const title = on ? 'Screen stays on. Tap to allow sleep.' : 'Keep the screen awake while you cook.';
  buttons.forEach((btn) => {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = title;
  });
}

export function bindWakeLock(buttons: HTMLButtonElement[]): void {
  const controls = buttons.filter(Boolean);
  if (!controls.length) return;
  let sentinel: WakeLockSentinel | null = null;
  let video: HTMLVideoElement | null = null;
  let wanted = false;
  let epoch = 0;

  controls.forEach((btn) => {
    btn.hidden = false;
    btn.addEventListener('click', () => {
      wanted = !wanted;
      if (wanted) void acquire();
      else release();
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (wanted && document.visibilityState === 'visible') void acquire();
  });

  async function acquire(): Promise<void> {
    const token = ++epoch;
    paint(controls, true);
    if (await tryWakeLock(token)) {
      if (token !== epoch || !wanted) return;
      stopVideo();
      return;
    }
    if (token !== epoch || !wanted) return;
    if (!(await tryVideo())) {
      if (token !== epoch) return;
      wanted = false;
      paint(controls, false);
    }
  }

  function release(): void {
    wanted = false;
    epoch++;
    releaseSentinel();
    stopVideo();
    paint(controls, false);
  }

  function releaseSentinel(): void {
    if (!sentinel) return;
    const current = sentinel;
    sentinel = null;
    current.release().catch(() => {});
  }

  async function tryWakeLock(token: number): Promise<boolean> {
    if (!('wakeLock' in navigator) || !window.isSecureContext) return false;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (token !== epoch || !wanted) {
        lock.release().catch(() => {});
        return true;
      }
      releaseSentinel();
      sentinel = lock;
      lock.addEventListener('release', () => {
        if (sentinel === lock) sentinel = null;
      });
      return true;
    } catch {
      return false;
    }
  }

  function ensureVideo(): HTMLVideoElement {
    if (video) return video;
    const el = document.createElement('video');
    el.id = 'wake-video';
    el.src = WAKE_SRC;
    el.muted = true;
    el.loop = true;
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    video = el;
    return el;
  }

  async function tryVideo(): Promise<boolean> {
    try {
      const el = ensureVideo();
      el.muted = true;
      await el.play();
      return !el.paused;
    } catch {
      return false;
    }
  }

  function stopVideo(): void {
    if (!video) return;
    video.pause();
  }
}
