import { APP, MENU, UNCOOKED } from './config';
import { isCookedItem, onCookedChange, toggleCookedFiles } from './cooked';
import { routeFromUrl, setUrl, weekPath } from './routing';
import { saveResume } from './resume';
import { current } from './state';
import { openInWeek, openSlug } from './render';
import type { CardItem } from './types';

let viewer!: HTMLElement;
let stage!: HTMLElement;
let vImg!: HTMLImageElement;
let vCap!: HTMLElement;
let vCount!: HTMLElement;
let btnPrev!: HTMLButtonElement;
let btnNext!: HTMLButtonElement;
let btnClose!: HTMLButtonElement;
let btnCooked!: HTMLButtonElement;
let onWeekRoute: ((week: string, slug: string | null) => void) | null = null;

let idx = 0;
let z = { s: 1, x: 0, y: 0 };
const pointers = new Map<number, { x: number; y: number }>();
type Gesture =
  | { type: 'pinch'; from: typeof z; dist: number; mid: { x: number; y: number } }
  | {
      type: 'pan' | 'swipe';
      start: { x: number; y: number };
      from: typeof z;
      t: number;
      moved: boolean;
    };
let gesture: Gesture | null = null;
let lastTap = 0;
let pushed = false;

export function initViewer(refs: {
  viewer: HTMLElement;
  stage: HTMLElement;
  vImg: HTMLImageElement;
  vCap: HTMLElement;
  vCount: HTMLElement;
  btnPrev: HTMLButtonElement;
  btnNext: HTMLButtonElement;
  btnClose: HTMLButtonElement;
  btnCooked: HTMLButtonElement;
  onWeekRoute?: (week: string, slug: string | null) => void;
}): void {
  viewer = refs.viewer;
  stage = refs.stage;
  vImg = refs.vImg;
  vCap = refs.vCap;
  vCount = refs.vCount;
  btnPrev = refs.btnPrev;
  btnNext = refs.btnNext;
  btnClose = refs.btnClose;
  btnCooked = refs.btnCooked;
  onWeekRoute = refs.onWeekRoute ?? null;

  btnCooked.addEventListener('click', onCookedClick);
  btnPrev.addEventListener('click', () => show(idx - 1));
  btnNext.addEventListener('click', () => show(idx + 1));
  btnClose.addEventListener('click', () => closeViewer(false));
  document.addEventListener('keydown', onKey);
  vImg.addEventListener('error', () => {
    if (vImg.getAttribute('src')) vCap.textContent = 'Could not load this card';
  });
  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);
  window.addEventListener('resize', () => {
    if (!viewer.hidden) resetZoom(false);
  });
  window.addEventListener('popstate', onPopState);
  onCookedChange(() => {
    if (!viewer.hidden) syncCookedButton();
  });
}

function applyTransform(animate: boolean): void {
  vImg.style.transition = animate ? 'transform .2s ease-out' : 'none';
  vImg.style.transform = 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')';
}

function clampPan(): void {
  const W = stage.clientWidth;
  const H = stage.clientHeight;
  const mx = Math.max(0, (vImg.clientWidth * z.s - W) / 2);
  const my = Math.max(0, (vImg.clientHeight * z.s - H) / 2);
  z.x = Math.min(mx, Math.max(-mx, z.x));
  z.y = Math.min(my, Math.max(-my, z.y));
}

function resetZoom(animate: boolean): void {
  z = { s: 1, x: 0, y: 0 };
  applyTransform(animate);
}

function zoomAt(s: number, fx: number, fy: number, from?: typeof z): void {
  const base = from || z;
  const cx = stage.clientWidth / 2;
  const cy = stage.clientHeight / 2;
  s = Math.min(6, Math.max(1, s));
  const k = s / base.s;
  z = {
    s,
    x: (fx - cx) - k * ((fx - cx) - base.x),
    y: (fy - cy) - k * ((fy - cy) - base.y)
  };
  clampPan();
}

function stagePoint(e: PointerEvent | WheelEvent): { x: number; y: number } {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function cardWeek(it: CardItem | undefined): string | null {
  return it?.week || current.week;
}

function syncCookedButton(): void {
  const it = current.images[idx];
  const week = cardWeek(it);
  if (!week || !current.images.length) {
    btnCooked.setAttribute('aria-pressed', 'false');
    btnCooked.classList.remove('on');
    return;
  }
  const cooked = it ? isCookedItem(it, week) : false;
  btnCooked.setAttribute('aria-pressed', cooked ? 'true' : 'false');
  btnCooked.classList.toggle('on', cooked);
}

function onCookedClick(): void {
  const it = current.images[idx];
  const week = cardWeek(it);
  if (!it || !week) return;
  const markingCooked = toggleCookedFiles(week, it.dishFiles?.length ? it.dishFiles : [it.name]);
  if (markingCooked) {
    btnCooked.classList.add('on');
    btnCooked.setAttribute('aria-pressed', 'true');
    closeViewer(false);
    return;
  }
  syncCookedButton();
}

function showPending(caption: string, preview: boolean): void {
  const pending = document.getElementById('viewer-pending');
  const name = document.getElementById('viewer-pending-name');
  if (preview) {
    vImg.hidden = true;
    vImg.removeAttribute('src');
    if (name) name.textContent = caption;
    if (pending) pending.hidden = false;
    return;
  }
  vImg.hidden = false;
  if (pending) pending.hidden = true;
}

function show(i: number): void {
  if (!current.images.length) return;
  idx = Math.max(0, Math.min(current.images.length - 1, i));
  const it = current.images[idx];
  resetZoom(false);
  showPending(it.caption, !!it.preview);
  if (!it.preview) {
    vImg.src = it.src;
    vImg.alt = it.caption;
  }
  vCap.textContent = it.caption;
  viewer.setAttribute('aria-label', it.caption);
  vCount.textContent = idx + 1 + ' / ' + current.images.length;
  const week = cardWeek(it);
  const wp = weekPath(week);
  if (!viewer.hidden && wp) setUrl(wp + '/' + it.slug, false);
  if (current.mode === 'uncooked') saveResume({ week: week || '', view: 'uncooked', slug: it.slug });
  else if (current.mode === 'menu') saveResume({ week: week || '', view: 'menu', slug: it.slug });
  else if (week) saveResume({ week, slug: it.slug });
  btnPrev.disabled = idx === 0;
  btnNext.disabled = idx === current.images.length - 1;
  syncCookedButton();
  [idx - 1, idx + 1].forEach((j) => {
    const src = current.images[j]?.src;
    if (src) {
      const p = new Image();
      p.src = src;
    }
  });
}

export function openViewer(i: number, push?: boolean): void {
  if (push !== false) {
    const it = current.images[Math.max(0, Math.min(current.images.length - 1, i))];
    const wp = weekPath(cardWeek(it));
    try {
      history.pushState({ viewer: true }, '', wp && it ? wp + '/' + it.slug : window.location.href);
      pushed = true;
    } catch {
      pushed = false;
    }
  }
  viewer.hidden = false;
  document.body.style.overflow = 'hidden';
  show(i);
  btnClose.focus();
}

export function closeViewer(fromPop?: boolean): void {
  if (viewer.hidden) return;
  viewer.hidden = true;
  document.body.style.overflow = '';
  viewer.setAttribute('aria-label', 'Recipe card');
  vImg.hidden = false;
  vImg.removeAttribute('src');
  const pending = document.getElementById('viewer-pending');
  if (pending) pending.hidden = true;
  pointers.clear();
  gesture = null;
  if (pushed && !fromPop) {
    pushed = false;
    history.back();
  } else if (!fromPop) setUrl(listPath(), false);
  pushed = false;
  if (current.mode === 'uncooked') saveResume({ week: '', view: 'uncooked', slug: null });
  else if (current.mode === 'menu') saveResume({ week: '', view: 'menu', slug: null });
  else if (current.week) saveResume({ week: current.week, slug: null });
}

function listPath(): string | null {
  if (current.mode === 'uncooked') return APP + UNCOOKED;
  if (current.mode === 'menu') return APP + MENU;
  return weekPath(current.week);
}

function onPopState(): void {
  const r = routeFromUrl();
  const listMode = current.mode === 'uncooked' || current.mode === 'menu';
  if (!r || r.uncooked || r.menu || !r.slug) closeViewer(true);
  if (!r || r.uncooked || r.menu) return;
  if (listMode) {
    if (r.slug && viewer.hidden) openInWeek(r.week, r.slug, false);
    return;
  }
  if (r.week !== current.week) {
    onWeekRoute?.(r.week, r.slug);
  } else if (r.slug && viewer.hidden) {
    openSlug(r.slug, false);
  }
}

function onKey(e: KeyboardEvent): void {
  if (viewer.hidden) return;
  if (e.key === 'ArrowRight') show(idx + 1);
  else if (e.key === 'ArrowLeft') show(idx - 1);
  else if (e.key === 'Escape') closeViewer(false);
}

function onWheel(e: WheelEvent): void {
  e.preventDefault();
  const p = stagePoint(e);
  zoomAt(z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), p.x, p.y);
  applyTransform(false);
}

function onPointerDown(e: PointerEvent): void {
  e.preventDefault();
  try {
    stage.setPointerCapture(e.pointerId);
  } catch {
    /* ignore */
  }
  pointers.set(e.pointerId, stagePoint(e));
  const pts = Array.from(pointers.values());
  if (pts.length === 2) {
    gesture = {
      type: 'pinch',
      from: { s: z.s, x: z.x, y: z.y },
      dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
      mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
    };
  } else if (pts.length === 1) {
    gesture = {
      type: z.s > 1.01 ? 'pan' : 'swipe',
      start: pts[0],
      from: { s: z.s, x: z.x, y: z.y },
      t: Date.now(),
      moved: false
    };
  }
}

function onPointerMove(e: PointerEvent): void {
  if (!pointers.has(e.pointerId) || !gesture) return;
  pointers.set(e.pointerId, stagePoint(e));
  const pts = Array.from(pointers.values());
  if (gesture.type === 'pinch' && pts.length >= 2) {
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    zoomAt(gesture.from.s * d / gesture.dist, gesture.mid.x, gesture.mid.y, gesture.from);
    z.x += mid.x - gesture.mid.x;
    z.y += mid.y - gesture.mid.y;
    clampPan();
    applyTransform(false);
  } else if (pts.length === 1 && gesture.type !== 'pinch') {
    const dx = pts[0].x - gesture.start.x;
    const dy = pts[0].y - gesture.start.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) gesture.moved = true;
    if (gesture.type === 'pan') {
      z.x = gesture.from.x + dx;
      z.y = gesture.from.y + dy;
      clampPan();
      applyTransform(false);
    } else if (gesture.type === 'swipe') {
      z.x = dx;
      z.y = Math.max(0, dy) * 0.6;
      applyTransform(false);
    }
  }
}

function endPointer(e: PointerEvent): void {
  if (!pointers.has(e.pointerId)) return;
  const p = stagePoint(e);
  pointers.delete(e.pointerId);
  if (!gesture) return;
  if (gesture.type === 'pinch') {
    if (pointers.size === 1) {
      const rest = Array.from(pointers.values())[0];
      gesture = {
        type: z.s > 1.01 ? 'pan' : 'swipe',
        start: rest,
        from: { s: z.s, x: z.x, y: z.y },
        t: Date.now(),
        moved: true
      };
    } else {
      gesture = null;
      if (z.s < 1.01) resetZoom(true);
    }
    return;
  }
  if (pointers.size) return;
  const g = gesture;
  gesture = null;
  const dx = p.x - g.start.x;
  const dy = p.y - g.start.y;
  if (g.type === 'swipe') {
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
      show(idx + (dx < 0 ? 1 : -1));
      return;
    }
    if (dy > 120 && Math.abs(dy) > Math.abs(dx)) {
      closeViewer(false);
      return;
    }
    resetZoom(true);
  }
  if (!g.moved && Date.now() - g.t < 300) {
    const now = Date.now();
    if (now - lastTap < 320) {
      lastTap = 0;
      if (z.s > 1.01) resetZoom(true);
      else {
        zoomAt(2.5, p.x, p.y);
        applyTransform(true);
      }
    } else {
      lastTap = now;
    }
  }
}
