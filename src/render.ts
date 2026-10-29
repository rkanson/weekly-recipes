import { APP, GROUPS, PREVIEW_RE, IMAGE_RE, SLOT_PREFIX_RE, UNCOOKED, collator } from './config';
import { cardSlug, cardSlugAliases, prettyName } from './cards';
import { hideCookedItem, isCookedItem, setCookedChangeHandler } from './cooked';
import { el } from './dom';
import { dirUrl, fileUrl, getListing } from './listing';
import { cardBaseName, photoFor, setPhotosChangeHandler } from './photos';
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

interface DishTile {
  name: string;
  dishFiles: string[];
}

const duplicateCopyRank = (file: string) => (/\(\d+\)\.[^.]+$/i.test(file) ? 1 : 0);

function pickCanonicalFile(names: string[]): string {
  let pick = names[0];
  for (const name of names) {
    const prev = pick;
    if (duplicateCopyRank(name) < duplicateCopyRank(prev)) pick = name;
    else if (
      duplicateCopyRank(name) === duplicateCopyRank(prev) &&
      SLOT_PREFIX_RE.test(prev) &&
      !SLOT_PREFIX_RE.test(name)
    ) {
      pick = name;
    } else if (
      duplicateCopyRank(name) === duplicateCopyRank(prev) &&
      SLOT_PREFIX_RE.test(prev) === SLOT_PREFIX_RE.test(name) &&
      collator.compare(name, prev) < 0
    ) {
      pick = name;
    }
  }
  return pick;
}

/** One tile per dish inside a day or bonus section. Prefer the weekday/bonus filename over a meal-slot copy. */
function dedupeNames(names: string[]): DishTile[] {
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const key = cardBaseName(name).toLowerCase();
    const list = groups.get(key);
    if (list) list.push(name);
    else groups.set(key, [name]);
  }
  return [...groups.values()].map((dishFiles) => ({
    name: pickCanonicalFile(dishFiles),
    dishFiles
  }));
}

function imageNames(items: ListingItem[]): string[] {
  return items
    .filter(
      (x) =>
        x.type === 'file' &&
        IMAGE_RE.test(x.name) &&
        x.name.charAt(0) !== '.' &&
        !PREVIEW_RE.test(x.name)
    )
    .map((x) => x.name);
}

function groupedFiles(names: string[]): DishTile[][] {
  const buckets = GROUPS.map(() => [] as string[]);
  names.forEach((n) => {
    for (let i = 0; i < GROUPS.length; i++) {
      if (GROUPS[i].test(n)) {
        buckets[i].push(n);
        break;
      }
    }
  });
  return buckets.map((b) => dedupeNames(b).sort((x, y) => collator.compare(x.name, y.name)));
}

function mtimeFor(items: ListingItem[], name: string): string | undefined {
  const hit = items.find((x) => x.type === 'file' && x.name === name);
  return hit?.mtime;
}

function appendTile(
  grid: HTMLElement,
  week: string,
  name: string,
  dishFiles: string[],
  caption: string,
  seen: Record<string, number>,
  items: ListingItem[],
  kicker?: string
): void {
  const idx = current.images.length;
  let slug = cardSlug(name);
  const base = slug;
  let k = 2;
  while (seen[slug]) slug = base + '-' + k++;
  seen[slug] = 1;
  const item = {
    name,
    src: fileUrl(week, name, mtimeFor(items, name)),
    caption,
    slug,
    slugAliases: cardSlugAliases(name),
    week,
    dishFiles
  };
  current.images.push(item);
  const tile = el('button', 'tile');
  tile.type = 'button';
  if (isCookedItem(item, week)) tile.classList.add('cooked');
  const img = el('img');
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = caption;
  const photo = photoFor(name);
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
  const cap = el('span', 'cap');
  if (kicker) cap.appendChild(el('span', 'cap-kicker', kicker));
  cap.appendChild(el('span', 'cap-name', caption));
  if (isCookedItem(item, week)) cap.appendChild(el('span', 'cap-flag', 'Cooked'));
  tile.appendChild(cap);
  tile.addEventListener('click', () => openViewerFn(idx));
  grid.appendChild(tile);
}

export function renderWeek(
  week: string,
  statusEl: HTMLElement,
  sectionsEl: HTMLElement,
  afterPaint?: (count: number) => void
): Promise<number> {
  const token = ++current.token;
  current.mode = 'week';
  current.week = week;
  sectionsEl.classList.add('board');
  sectionsEl.replaceChildren();
  setStatus(statusEl, 'Loading recipes…');
  setUrl(weekPath(week) || '/app#' + encodeURIComponent(week), false);
  saveResume({ week, slug: null });

  let latest: ListingItem[] | null = null;
  let count = 0;

  const paint = (items: ListingItem[]): number => {
    if (token !== current.token) return -1;
    latest = items;
    const sections = groupedFiles(imageNames(items));

      current.images = [];
      const seen: Record<string, number> = {};
      const frag = document.createDocumentFragment();
      let hiddenCooked = 0;
      sections.forEach((b, gi) => {
        if (!b.length) return;
        const visible = b.filter((entry) => {
          const probe = {
            name: entry.name,
            src: '',
            caption: '',
            slug: '',
            slugAliases: [],
            week,
            dishFiles: entry.dishFiles
          };
          if (!hideCookedItem(week, probe)) return true;
          hiddenCooked++;
          return false;
        });
        if (!visible.length) return;
        const sec = el('section', 'section ' + GROUPS[gi].key);
        sec.appendChild(el('h2', undefined, GROUPS[gi].title));
        const grid = el('div', 'grid');
        visible.forEach((entry) =>
          appendTile(
            grid,
            week,
            entry.name,
            entry.dishFiles,
            prettyName(entry.name),
            seen,
            items,
            GROUPS[gi].title
          )
        );
        sec.appendChild(grid);
        frag.appendChild(sec);
      });
      sectionsEl.replaceChildren(frag);
      count = current.images.length;
      setStatus(
        statusEl,
        count
          ? ''
          : hiddenCooked
            ? 'All recipes this week are marked cooked.'
            : 'No recipe cards in this week yet.'
      );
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
        'Could not load this week (' + err.message + '). Pull to refresh.',
        true
      );
      return 0;
    });
}

export function renderUncooked(
  statusEl: HTMLElement,
  sectionsEl: HTMLElement,
  afterPaint?: (count: number) => void
): Promise<number> {
  const token = ++current.token;
  current.mode = 'uncooked';
  current.week = null;
  sectionsEl.classList.remove('board');
  sectionsEl.replaceChildren();
  setStatus(statusEl, 'Loading uncooked recipes…');
  setUrl(APP + UNCOOKED, false);
  saveResume({ week: '', view: 'uncooked', slug: null });

  const weeks = current.weeks.slice();
  const loaded = new Map<string, ListingItem[]>();
  let pending = weeks.length;
  let failed = 0;

  const paint = (): number => {
    if (token !== current.token) return -1;
    current.images = [];
    const frag = document.createDocumentFragment();
    let hiddenCooked = 0;
    weeks.forEach((week) => {
      const items = loaded.get(week.name);
      if (!items) return;
      const names = imageNames(items);
      const seen: Record<string, number> = {};
      const cards: { name: string; dishFiles: string[]; caption: string }[] = [];
      groupedFiles(names).forEach((b, gi) => {
        b.forEach((entry) => {
          const probe = {
            name: entry.name,
            src: '',
            caption: '',
            slug: '',
            slugAliases: [],
            week: week.name,
            dishFiles: entry.dishFiles
          };
          if (hideCookedItem(week.name, probe)) {
            hiddenCooked++;
            return;
          }
          const day = GROUPS[gi].title;
          cards.push({
            name: entry.name,
            dishFiles: entry.dishFiles,
            caption: day + ' · ' + prettyName(entry.name)
          });
        });
      });
      if (!cards.length) return;
      const sec = el('section', 'section uncooked');
      sec.appendChild(el('h2', undefined, weekLabel(week)));
      const grid = el('div', 'grid');
      cards.forEach((card) =>
        appendTile(grid, week.name, card.name, card.dishFiles, card.caption, seen, items)
      );
      sec.appendChild(grid);
      frag.appendChild(sec);
    });
    sectionsEl.replaceChildren(frag);
    const count = current.images.length;
    if (pending > 0) setStatus(statusEl, count ? '' : 'Loading uncooked recipes…');
    else if (count) setStatus(statusEl, '');
    else if (failed === weeks.length) {
      setStatus(statusEl, 'Could not load recipes. Pull to refresh.', true);
    } else if (hiddenCooked) setStatus(statusEl, 'Every recipe is marked cooked.');
    else setStatus(statusEl, 'No uncooked recipes.');
    afterPaint?.(count);
    return count;
  };

  setPhotosChangeHandler(() => {
    if (token !== current.token) return;
    paint();
  });
  setCookedChangeHandler(() => {
    if (token !== current.token) return;
    paint();
  });

  if (!weeks.length) {
    pending = 0;
    paint();
    return Promise.resolve(0);
  }

  return Promise.all(
    weeks.map((week) =>
      getListing(dirUrl(week.name), (items) => {
        if (token !== current.token) return;
        loaded.set(week.name, items);
        paint();
      })
        .catch(() => {
          failed++;
        })
        .finally(() => {
          pending--;
          if (token === current.token) paint();
        })
    )
  ).then(() => (token === current.token ? current.images.length : -1));
}

export function openInWeek(week: string, slug: string, push?: boolean): boolean {
  for (let i = 0; i < current.images.length; i++) {
    const it = current.images[i];
    if (it.week !== week) continue;
    if (it.slug === slug || it.slugAliases.indexOf(slug) >= 0) {
      openViewerFn(i, push);
      return true;
    }
  }
  return false;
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
  let wanted = activeRoute?.uncooked ? null : (activeRoute?.week ?? null);
  const resume = loadResume();
  if (!activeRoute && resume?.view === 'uncooked') {
    activeRoute = { week: resume.week, slug: resume.slug ?? null, uncooked: true };
  }
  if (!wanted && !activeRoute?.uncooked && resume?.week && weeks.some((w) => w.name === resume.week)) {
    wanted = resume.week;
    if (!activeRoute && resume.slug) activeRoute = { week: resume.week, slug: resume.slug };
  }

  weekSel.replaceChildren();
  const all = el('option', undefined, 'All uncooked');
  all.value = UNCOOKED;
  weekSel.appendChild(all);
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
  if (activeRoute?.uncooked) {
    weekSel.value = UNCOOKED;
    syncWeekNav(weekSel, weeks);
    let opened = false;
    const slug = activeRoute.slug;
    const fromWeek = activeRoute.week;
    const pushCard = !!slug && !urlHasCardSlug(slug);
    renderUncooked(statusEl, sectionsEl, (count) => {
      if (!opened && slug && fromWeek && count > 0) opened = openInWeek(fromWeek, slug, pushCard);
    });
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
