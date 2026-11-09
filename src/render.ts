import { APP, GROUPS, MENU, SLOT_PREFIX_RE, UNCOOKED, collator } from './config';
import { cardSlug, cardSlugAliases, prettyName } from './cards';
import { hideCookedItem, isCookedItem, setCookedChangeHandler } from './cooked';
import { el } from './dom';
import { dirUrl, fileUrl, getListing } from './listing';
import { imageForMenuFile, mealCopy, menuFilesFor, recipeImageNames, uncoveredMenuFiles } from './menu';
import { cardBaseName, photoFor, setPhotosChangeHandler } from './photos';
import { setUrl, weekPath } from './routing';
import { loadResume, saveResume } from './resume';
import { current } from './state';
import type { CardItem, ListingItem, RouteTarget, WeekInfo } from './types';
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

function namesForWeek(week: string, items: ListingItem[]): { images: string[]; previews: string[] } {
  const images = recipeImageNames(items);
  return { images, previews: uncoveredMenuFiles(images, menuFilesFor(week, current.menus)) };
}

interface MealRow {
  name: string;
  menuFile: string;
  dishFiles: string[];
  slot: string;
  preview: boolean;
  imageName: string | null;
}

function mealRows(items: ListingItem[], files: string[]): MealRow[] {
  const images = recipeImageNames(items);
  const uncovered = new Set(uncoveredMenuFiles(images, files));
  const rows: MealRow[] = [];
  groupedFiles(files).forEach((bucket, gi) => {
    bucket.forEach((entry) => {
      const imageName = imageForMenuFile(entry.name, images);
      const dishFiles =
        imageName && entry.dishFiles.indexOf(imageName) < 0 ? entry.dishFiles.concat(imageName) : entry.dishFiles;
      rows.push({
        name: imageName || entry.name,
        menuFile: entry.name,
        dishFiles,
        slot: GROUPS[gi].title,
        preview: !imageName || uncovered.has(entry.name),
        imageName
      });
    });
  });
  return rows;
}

/** Next posted week after the one on screen. That is the menu a phone has not opened yet. */
function menuJumpTarget(openWeek: string | null): WeekInfo | null {
  const open = openWeek ? current.weeks.find((w) => w.name === openWeek) : null;
  const floor = open ? open.date : Date.now();
  const upcoming = current.weeks
    .filter((w) => w.name !== openWeek && w.date > floor && menuFilesFor(w.name, current.menus).length > 0)
    .sort((a, b) => a.date - b.date);
  return upcoming[0] || null;
}

function syncMenuJump(openWeek: string | null): void {
  const btn = document.getElementById('menu-jump');
  if (!btn) return;
  const target = current.mode === 'menu' ? null : menuJumpTarget(openWeek);
  const label = btn.querySelector('.menu-jump-label');
  if (!target) {
    btn.hidden = true;
    return;
  }
  const text = weekLabel(target);
  if (label) label.textContent = text;
  btn.setAttribute('aria-label', 'Open the posted menu, ' + text);
  btn.hidden = false;
}

function appendMeal(
  plan: HTMLElement,
  week: string,
  row: MealRow,
  items: ListingItem[],
  seen: Record<string, number>,
  note: boolean
): void {
  const shown = row.imageName || row.name;
  const copy = mealCopy(row.menuFile, week, current.menus);
  const caption = copy.name;
  const item: CardItem = {
    name: shown,
    src: row.imageName ? fileUrl(week, row.imageName, mtimeFor(items, row.imageName)) : '',
    caption,
    slug: cardSlug(shown),
    slugAliases: cardSlugAliases(shown),
    week,
    dishFiles: row.dishFiles,
    preview: row.preview
  };
  const cooked = isCookedItem(item, week);
  const interactive = !row.preview;
  const btn = el(interactive ? 'button' : 'div', cooked ? 'meal cooked' : 'meal');
  if (interactive && btn instanceof HTMLButtonElement) btn.type = 'button';
  btn.appendChild(el('span', 'meal-slot', row.slot));
  btn.appendChild(el('span', 'meal-name', caption));
  if (copy.detail) btn.appendChild(el('span', 'meal-detail', copy.detail));
  if (row.preview && note) btn.appendChild(el('span', 'meal-note', 'Picture coming'));
  else if (cooked) btn.appendChild(el('span', 'meal-note', 'Cooked'));
  if (interactive) {
    let slug = item.slug;
    const base = slug;
    let k = 2;
    while (seen[slug]) slug = base + '-' + k++;
    seen[slug] = 1;
    item.slug = slug;
    const idx = current.images.length;
    current.images.push(item);
    if (row.imageName && item.src) {
      const img = el('img', 'meal-thumb');
      img.alt = '';
      img.src = item.src;
      img.addEventListener('error', () => {
        img.remove();
      });
      btn.appendChild(img);
    }
    btn.addEventListener('click', () => openViewerFn(idx));
  }
  plan.appendChild(btn);
}

function paintPlans(
  sectionsEl: HTMLElement,
  blocks: { title: string | null; week: string; items: ListingItem[]; files: string[] }[],
  statusEl: HTMLElement,
  readyStatus: string,
  emptyStatus: string,
  pending: boolean
): number {
  current.images = [];
  const frag = document.createDocumentFragment();
  let hiddenCooked = 0;
  let shown = 0;
  blocks.forEach((block) => {
    const seen: Record<string, number> = {};
    const visible = mealRows(block.items, block.files).filter((row) => {
      const probe: CardItem = {
        name: row.name,
        src: '',
        caption: '',
        slug: '',
        slugAliases: [],
        week: block.week,
        dishFiles: row.dishFiles
      };
      if (!hideCookedItem(block.week, probe)) return true;
      hiddenCooked++;
      return false;
    });
    if (!visible.length) return;
    shown += visible.length;
    const mixed = visible.some((row) => !row.preview);
    const sec = el('section', 'section menu-plan');
    if (block.title) sec.appendChild(el('h2', undefined, block.title));
    const plan = el('div', 'plan');
    if (block.title && !mixed) plan.appendChild(el('p', 'plan-note', 'Pictures show up as the cards are made.'));
    visible.forEach((row) => appendMeal(plan, block.week, row, block.items, seen, mixed && row.preview));
    sec.appendChild(plan);
    frag.appendChild(sec);
  });
  sectionsEl.replaceChildren(frag);
  if (pending) setStatus(statusEl, shown ? '' : 'Loading menu…');
  else if (shown) setStatus(statusEl, readyStatus);
  else if (hiddenCooked) setStatus(statusEl, 'Every posted meal is marked cooked.');
  else setStatus(statusEl, emptyStatus);
  return shown;
}

function syncWeekPreviewMark(week: string, previewing: boolean): void {
  const sel = document.getElementById('week') as HTMLSelectElement | null;
  if (!sel) return;
  for (const opt of sel.options) {
    if (opt.value !== week) continue;
    const base = (opt.dataset.label || opt.textContent || '').replace(/ · Preview$/, '');
    opt.dataset.label = base;
    opt.textContent = previewing ? base + ' · Preview' : base;
  }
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
  kicker?: string,
  preview?: boolean
): void {
  const idx = current.images.length;
  let slug = cardSlug(name);
  const base = slug;
  let k = 2;
  while (seen[slug]) slug = base + '-' + k++;
  seen[slug] = 1;
  const copy = preview ? mealCopy(name, week, current.menus) : null;
  const label = copy ? copy.name : caption;
  const item = {
    name,
    src: preview ? '' : fileUrl(week, name, mtimeFor(items, name)),
    caption: label,
    slug,
    slugAliases: cardSlugAliases(name),
    week,
    dishFiles,
    preview: !!preview
  };
  current.images.push(item);
  const tile = el('button', 'tile');
  tile.type = 'button';
  if (isCookedItem(item, week)) tile.classList.add('cooked');
  if (preview) {
    tile.classList.add('preview');
    const body = el('span', 'preview-body');
    if (kicker) body.appendChild(el('span', 'cap-kicker', kicker));
    body.appendChild(el('span', 'cap-name', label));
    if (copy && copy.detail) body.appendChild(el('span', 'preview-detail', copy.detail));
    tile.appendChild(body);
  } else {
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
  }
  const cap = el('span', 'cap');
  if (!preview && kicker) cap.appendChild(el('span', 'cap-kicker', kicker));
  if (!preview) cap.appendChild(el('span', 'cap-name', caption));
  if (preview) cap.appendChild(el('span', 'cap-flag', 'Picture coming'));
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
    const listed = namesForWeek(week, items);
    const posted = menuFilesFor(week, current.menus);
    syncWeekPreviewMark(week, listed.previews.length > 0);
    syncMenuJump(week);
    if (posted.length && !listed.images.length) {
      sectionsEl.classList.remove('board');
      count = paintPlans(
        sectionsEl,
        [{ title: null, week, items, files: posted }],
        statusEl,
        'Pictures show up here as the cards are made.',
        'No meals posted for this week.',
        false
      );
      afterPaint?.(count);
      return count;
    }
    sectionsEl.classList.add('board');
    const previewNames = new Set(listed.previews);
    const sections = groupedFiles(listed.images.concat(listed.previews));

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
            GROUPS[gi].title,
            previewNames.has(entry.name)
          )
        );
        sec.appendChild(grid);
        frag.appendChild(sec);
      });
      sectionsEl.replaceChildren(frag);
      count = current.images.length;
      const previewCount = current.images.filter((item) => item.preview).length;
      setStatus(
        statusEl,
        count
          ? previewCount === count
            ? 'Pictures show up here as the cards are made.'
            : ''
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
      if (menuFilesFor(week, current.menus).length) {
        paint([]);
        return count;
      }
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
      const listed = namesForWeek(week.name, items);
      const previewNames = new Set(listed.previews);
      const seen: Record<string, number> = {};
      const cards: { name: string; dishFiles: string[]; caption: string; preview: boolean }[] = [];
      groupedFiles(listed.images.concat(listed.previews)).forEach((b, gi) => {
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
            caption: day + ' · ' + prettyName(entry.name),
            preview: previewNames.has(entry.name)
          });
        });
      });
      if (!cards.length) return;
      const sec = el('section', 'section uncooked');
      sec.appendChild(el('h2', undefined, weekLabel(week)));
      const grid = el('div', 'grid');
      cards.forEach((card) =>
        appendTile(grid, week.name, card.name, card.dishFiles, card.caption, seen, items, undefined, card.preview)
      );
      sec.appendChild(grid);
      frag.appendChild(sec);
    });
    sectionsEl.replaceChildren(frag);
    const count = current.images.length;
    syncMenuJump(null);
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
          if (menuFilesFor(week.name, current.menus).length) loaded.set(week.name, []);
          else failed++;
        })
        .finally(() => {
          pending--;
          if (token === current.token) paint();
        })
    )
  ).then(() => (token === current.token ? current.images.length : -1));
}

export function renderMenu(
  statusEl: HTMLElement,
  sectionsEl: HTMLElement,
  afterPaint?: (count: number) => void
): Promise<number> {
  const token = ++current.token;
  current.mode = 'menu';
  current.week = null;
  sectionsEl.classList.remove('board');
  sectionsEl.replaceChildren();
  setStatus(statusEl, 'Loading menu…');
  setUrl(APP + MENU, false);
  saveResume({ week: '', view: 'menu', slug: null });
  syncMenuJump(null);

  const weeks = current.weeks.filter((week) => menuFilesFor(week.name, current.menus).length > 0);
  const loaded = new Map<string, ListingItem[]>();
  let pending = weeks.length;
  let failed = 0;

  const paint = (): number => {
    if (token !== current.token) return -1;
    const blocks = weeks
      .filter((week) => loaded.has(week.name))
      .map((week) => ({
        title: weekLabel(week),
        week: week.name,
        items: loaded.get(week.name) || [],
        files: menuFilesFor(week.name, current.menus)
      }));
    const count = paintPlans(
      sectionsEl,
      blocks,
      statusEl,
      '',
      failed === weeks.length && weeks.length ? 'Could not load the menu. Pull to refresh.' : 'No menu posted.',
      pending > 0
    );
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
          if (menuFilesFor(week.name, current.menus).length) loaded.set(week.name, []);
          else failed++;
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

export function ensureMenuOption(weekSel: HTMLSelectElement): void {
  const show = current.mode === 'menu' || current.menus.some((menu) => menu.files.length > 0);
  const existing = Array.from(weekSel.options).find((opt) => opt.value === MENU);
  if (show && !existing) {
    const opt = el('option', undefined, 'Menu');
    opt.value = MENU;
    const first = weekSel.options[0];
    if (first) weekSel.insertBefore(opt, first);
    else weekSel.appendChild(opt);
  } else if (!show && existing) existing.remove();
}

export function populateWeeks(
  weeks: WeekInfo[],
  weekSel: HTMLSelectElement,
  statusEl: HTMLElement,
  sectionsEl: HTMLElement,
  route: RouteTarget | null,
  diskWeeks?: WeekInfo[]
): void {
  current.weeks = weeks;
  let activeRoute = route;
  let wanted = activeRoute?.uncooked || activeRoute?.menu ? null : (activeRoute?.week ?? null);
  const resume = loadResume();
  if (!activeRoute && resume?.view === 'menu') {
    activeRoute = { week: resume.week, slug: resume.slug ?? null, menu: true };
  } else if (!activeRoute && resume?.view === 'uncooked') {
    activeRoute = { week: resume.week, slug: resume.slug ?? null, uncooked: true };
  }
  if (!wanted && !activeRoute?.uncooked && !activeRoute?.menu && resume?.week && weeks.some((w) => w.name === resume.week)) {
    wanted = resume.week;
    if (!activeRoute && resume.slug) activeRoute = { week: resume.week, slug: resume.slug };
  }

  weekSel.replaceChildren();
  const postedAny = current.menus.some((menu) => menu.files.length > 0);
  if (postedAny || activeRoute?.menu) {
    const menu = el('option', undefined, 'Menu');
    menu.value = MENU;
    weekSel.appendChild(menu);
  }
  const all = el('option', undefined, 'All uncooked');
  all.value = UNCOOKED;
  weekSel.appendChild(all);
  const onDisk = new Set((diskWeeks || weeks).map((w) => w.name));
  weeks.forEach((w) => {
    const label = weekLabel(w);
    const posted = current.menus.some((menu) => menu.week === w.name && menu.files.length > 0);
    const o = el('option', undefined, posted && !onDisk.has(w.name) ? label + ' · Preview' : label);
    o.value = w.name;
    o.title = w.name;
    o.dataset.label = label;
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
  if (activeRoute?.menu) {
    weekSel.value = MENU;
    syncWeekNav(weekSel, weeks);
    syncMenuJump(null);
    let opened = false;
    const slug = activeRoute.slug;
    const fromWeek = activeRoute.week;
    const pushCard = !!slug && !urlHasCardSlug(slug);
    renderMenu(statusEl, sectionsEl, (count) => {
      if (!opened && slug && fromWeek && count > 0) opened = openInWeek(fromWeek, slug, pushCard);
    });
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
