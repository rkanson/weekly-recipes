import { GROUPS, PHOTO_GROUPS, PREVIEW_RE, IMAGE_RE, collator } from './config';
import { cardSlug, cardSlugAliases, prettyName } from './cards';
import { hideCookedCard, isCooked, setCookedChangeHandler } from './cooked';
import { el } from './dom';
import { dirUrl, fileUrl, getListing } from './listing';
import { photoFor, setPhotosChangeHandler } from './photos';
import { setUrl, weekPath } from './routing';
import { loadResume, saveResume } from './resume';
import { current } from './state';
import type { ListingItem, RouteTarget, WeekInfo } from './types';
import { defaultWeekIndex, weekLabel } from './weeks';
import { syncWeekNav } from './week-nav';

let openViewerFn: (i: number, push?: boolean) => void = () => {};

export function bindOpenViewer(fn: (i: number, push?: boolean) => void): void {
  openViewerFn = fn;
}

export function setStatus(statusEl: HTMLElement, msg: string, isError?: boolean): void {
  statusEl.textContent = msg || '';
  statusEl.hidden = !msg;
  statusEl.classList.toggle('error', !!isError);
}

function urlHasCardSlug(slug: string): boolean {
  return window.location.pathname.replace(/\/+$/, '').endsWith('/' + slug);
}

export function renderWeek(
  week: string,
  statusEl: HTMLElement,
  sectionsEl: HTMLElement,
  afterPaint?: (count: number) => void
): Promise<number> {
  const token = ++current.token;
  current.week = week;
  sectionsEl.replaceChildren();
  setStatus(statusEl, 'Loading recipes…');
  setUrl(weekPath(week) || '/app#' + encodeURIComponent(week), false);
  saveResume({ week, slug: null });

  let latest: ListingItem[] | null = null;
  let count = 0;

  const paint = (items: ListingItem[]): number => {
    if (token !== current.token) return -1;
    latest = items;
    const files = items
        .filter(
          (x) =>
            x.type === 'file' &&
            IMAGE_RE.test(x.name) &&
            x.name.charAt(0) !== '.' &&
            !PREVIEW_RE.test(x.name)
        )
        .map((x) => x.name);

      const buckets = GROUPS.map(() => [] as string[]);
      files.forEach((n) => {
        for (let i = 0; i < GROUPS.length; i++) {
          if (GROUPS[i].test(n)) {
            buckets[i].push(n);
            break;
          }
        }
      });
      buckets.forEach((b) => b.sort((x, y) => collator.compare(x, y)));

      current.images = [];
      const seen: Record<string, number> = {};
      const frag = document.createDocumentFragment();
      buckets.forEach((b, gi) => {
        if (!b.length) return;
        const sec = el('section', 'section ' + GROUPS[gi].key);
        sec.appendChild(el('h2', undefined, GROUPS[gi].title));
        const grid = el('div', 'grid');
        b.forEach((name) => {
          if (hideCookedCard(week, name)) return;
          const idx = current.images.length;
          let slug = cardSlug(name);
          const base = slug;
          let k = 2;
          while (seen[slug]) slug = base + '-' + k++;
          seen[slug] = 1;
          const aliases = cardSlugAliases(name);
          const item = {
            name,
            src: fileUrl(week, name),
            caption: prettyName(name),
            slug,
            slugAliases: aliases
          };
          current.images.push(item);
          const tile = el('button', 'tile');
          tile.type = 'button';
          if (isCooked(week, name)) tile.classList.add('cooked');
          const img = el('img');
          img.loading = 'lazy';
          img.decoding = 'async';
          img.alt = item.caption;
          const photo = (PHOTO_GROUPS[GROUPS[gi].key] ?? PHOTO_GROUPS.other) ? photoFor(name) : null;
          tile.classList.add(photo ? 'photo' : 'card');
          img.src = photo || item.src;
          img.addEventListener('error', () => {
            if (tile.classList.contains('photo')) {
              tile.classList.remove('photo');
              tile.classList.add('card');
              img.src = item.src;
            } else {
              tile.hidden = true;
            }
          });
          tile.appendChild(img);
          tile.appendChild(el('span', 'cap', item.caption));
          tile.addEventListener('click', () => openViewerFn(idx));
          grid.appendChild(tile);
        });
        sec.appendChild(grid);
        frag.appendChild(sec);
      });
      sectionsEl.replaceChildren(frag);
      count = current.images.length;
      setStatus(statusEl, count ? '' : 'No recipe cards in this week yet.');
      afterPaint?.(count);
      return count;
    };

  setPhotosChangeHandler(() => {
    if (token !== current.token || !latest) return;
    paint(latest);
  });

  setCookedChangeHandler(() => {
    if (token !== current.token || !latest) return;
    paint(latest);
  });

  return getListing(dirUrl(week), (items) => {
    paint(items);
  })
    .then(() => (token === current.token ? count : -1))
    .catch((err: Error) => {
      if (token !== current.token) return -1;
      if (latest) return count;
      setStatus(
        statusEl,
        'Could not load this week (' + err.message + '). Pull to refresh or tap ↻.',
        true
      );
      return 0;
    });
}

export function openSlug(slug: string, push?: boolean): boolean {
  for (let i = 0; i < current.images.length; i++) {
    const it = current.images[i];
    if (it.slug === slug) {
      openViewerFn(i, push);
      return true;
    }
    for (const a of it.slugAliases) {
      if (a === slug) {
        openViewerFn(i, push);
        return true;
      }
    }
  }
  return false;
}

export function populateWeeks(
  weeks: WeekInfo[],
  weekSel: HTMLSelectElement,
  statusEl: HTMLElement,
  sectionsEl: HTMLElement,
  route: RouteTarget | null
): void {
  current.weeks = weeks;
  let activeRoute = route;
  let wanted = activeRoute?.week ?? null;
  const resume = loadResume();
  if (!wanted && resume?.week && weeks.some((w) => w.name === resume.week)) {
    wanted = resume.week;
    if (!activeRoute && resume.slug) activeRoute = { week: resume.week, slug: resume.slug };
  }

  weekSel.replaceChildren();
  weeks.forEach((w) => {
    const o = el('option', undefined, weekLabel(w));
    o.value = w.name;
    o.title = w.name;
    weekSel.appendChild(o);
  });
  weekSel.disabled = weeks.length === 0;
  syncWeekNav(weekSel, weeks);

  if (!weeks.length) {
    weekSel.appendChild(el('option', undefined, 'No weeks yet'));
    sectionsEl.replaceChildren();
    setStatus(statusEl, 'No week folders found yet.');
    return;
  }
  if (wanted && weeks.some((w) => w.name === wanted)) {
    weekSel.value = wanted;
    syncWeekNav(weekSel, weeks);
    let opened = false;
    const slug = activeRoute?.slug;
    const pushCard = !!slug && !urlHasCardSlug(slug);
    renderWeek(wanted, statusEl, sectionsEl, (count) => {
      if (!opened && slug && count > 0) opened = openSlug(slug, pushCard);
    });
    return;
  }
  const order = [defaultWeekIndex(weeks)];
  for (let j = 0; j < weeks.length; j++) if (order.indexOf(j) < 0) order.push(j);
  (function tryOrder(k: number) {
    if (k >= order.length) return;
    const i = order[k];
    weekSel.value = weeks[i].name;
    syncWeekNav(weekSel, weeks);
    renderWeek(weeks[i].name, statusEl, sectionsEl).then((count) => {
      if (count === 0) tryOrder(k + 1);
    });
  })(0);
}
