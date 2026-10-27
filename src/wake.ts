export function bindWakeLock(btn: HTMLButtonElement): void {
  let wakeLock: WakeLockSentinel | null = null;
  let wakeWanted = false;
  if (!('wakeLock' in navigator) || !window.isSecureContext) return;
  btn.hidden = false;
  btn.addEventListener('click', () => {
    wakeWanted = !wakeWanted;
    if (wakeWanted) acquireWake();
    else releaseWake();
  });
  document.addEventListener('visibilitychange', () => {
    if (wakeWanted && document.visibilityState === 'visible') acquireWake();
  });

  function acquireWake(): void {
    navigator.wakeLock
      .request('screen')
      .then((l) => {
        wakeLock = l;
        btn.classList.add('on');
        btn.textContent = 'Screen stays on';
        l.addEventListener('release', () => {
          if (!wakeWanted) btn.classList.remove('on');
        });
      })
      .catch(() => {
        wakeWanted = false;
        btn.classList.remove('on');
        btn.textContent = 'Keep screen on';
      });
  }
  function releaseWake(): void {
    if (wakeLock) wakeLock.release().catch(() => {});
    wakeLock = null;
    btn.classList.remove('on');
    btn.textContent = 'Keep screen on';
  }
}
