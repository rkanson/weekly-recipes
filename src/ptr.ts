export function bindPullToRefresh(onRefresh: () => void, viewerHidden: () => boolean): void {
  const ptr = { active: false, startY: 0, pulling: false };
  function scrollTop(): number {
    return window.scrollY || document.documentElement.scrollTop || 0;
  }
  function setPull(px: number): void {
    document.body.style.setProperty('--ptr-offset', Math.min(px, 96) + 'px');
    document.body.classList.toggle('ptr-pulling', px > 8);
  }
  window.addEventListener(
    'touchstart',
    (e) => {
      if (!viewerHidden() || e.touches.length !== 1 || scrollTop() > 2) return;
      ptr.active = true;
      ptr.startY = e.touches[0].clientY;
      ptr.pulling = false;
      document.body.classList.add('ptr-ready');
    },
    { passive: true }
  );
  window.addEventListener(
    'touchmove',
    (e) => {
      if (!ptr.active || !viewerHidden()) return;
      const dy = e.touches[0].clientY - ptr.startY;
      if (dy <= 0) {
        setPull(0);
        return;
      }
      if (dy > 12) ptr.pulling = true;
      if (ptr.pulling) {
        setPull(dy * 0.45);
        if (dy > 10 && e.cancelable) e.preventDefault();
      }
    },
    { passive: false }
  );
  function endPull(): void {
    if (!ptr.active) return;
    const offset =
      parseFloat((document.body.style.getPropertyValue('--ptr-offset') || '0').replace('px', '')) || 0;
    ptr.active = false;
    document.body.classList.remove('ptr-ready', 'ptr-pulling');
    setPull(0);
    if (ptr.pulling && offset >= 52) onRefresh();
    ptr.pulling = false;
  }
  window.addEventListener('touchend', endPull);
  window.addEventListener('touchcancel', endPull);
}
