import { MENU, UNCOOKED } from './config';
import { loadShowCooked, saveShowCooked } from './cooked';
import { $ } from './dom';
import { dirUrl, getListing } from './listing';
import { loadPhotos } from './photos';
import { bindOpenViewer, ensureMenuOption, populateWeeks, renderMenu, renderUncooked, renderWeek, setStatus } from './render';
import { routeFromUrl } from './routing';
import { openViewer } from './viewer';
import { mergeMenuWeeks, parseWeeksFromListing } from './weeks';
import { bindWeekNav } from './week-nav';
import { initViewer } from './viewer';
import { bindPullToRefresh } from './ptr';
import { initStoreSync } from './store-sync';
import { bindWakeLock } from './wake';
import { current } from './state';
import { syncWeekNav } from './week-nav';
import type { ListingItem, MenuWeek, RouteTarget, WeekInfo } from './types';
import { openSlug } from './render';
import { initNotifications } from './notify';

const weekSel = $('week') as HTMLSelectElement;
const statusEl = $('status');
const sectionsEl = $('sections');
const viewer = $('viewer');
const weekPrev = $('week-prev') as HTMLButtonElement;
const weekNext = $('week-next') as HTMLButtonElement;

let weekChoiceEpoch = 0;
let diskWeeks: WeekInfo[] = [];
let weeksReady = false;
function noteWeekChoice(): void {
  weekChoiceEpoch++;
}

function openRoute(): RouteTarget | null {
  if (current.mode === 'menu') return { week: '', slug: null, menu: true };
  if (current.mode === 'uncooked') return { week: '', slug: null, uncooked: true };
  if (current.week) return { week: current.week, slug: null };
  return null;
}

function showWeeks(route: RouteTarget | null | 'from-url'): void {
  const weeks = mergeMenuWeeks(diskWeeks, current.menus);
  current.weeks = weeks;
  const resolved = route === 'from-url' ? routeFromUrl() : route;
  populateWeeks(weeks, weekSel, statusEl, sectionsEl, resolved, diskWeeks);
}

function applyPostedMenus(menus: MenuWeek[]): void {
  current.menus = menus;
  if (!weeksReady) return;
  const weeks = mergeMenuWeeks(diskWeeks, menus);
  const same =
    weeks.length === current.weeks.length && weeks.every((week, i) => week.name === current.weeks[i].name);
  const selected = weekSel.value;
  current.weeks = weeks;
  if (!same) {
    populateWeeks(weeks, weekSel, statusEl, sectionsEl, openRoute(), diskWeeks);
    if (selected && Array.from(weekSel.options).some((opt) => opt.value === selected)) weekSel.value = selected;
    return;
  }
  ensureMenuOption(weekSel);
  if (selected && Array.from(weekSel.options).some((opt) => opt.value === selected)) weekSel.value = selected;
  if (current.mode === 'menu') renderMenu(statusEl, sectionsEl);
  else if (current.mode === 'uncooked') renderUncooked(statusEl, sectionsEl);
  else if (current.week) renderWeek(current.week, statusEl, sectionsEl);
}

bindOpenViewer(openViewer);

initViewer({
  viewer,
  stage: $('stage'),
  vImg: $('viewer-img') as HTMLImageElement,
  vCap: $('viewer-caption'),
  vCount: $('viewer-count'),
  btnPrev: $('viewer-prev') as HTMLButtonElement,
  btnNext: $('viewer-next') as HTMLButtonElement,
  btnClose: $('viewer-close') as HTMLButtonElement,
  btnCooked: $('viewer-cooked') as HTMLButtonElement,
  onWeekRoute: (week, slug) => {
    noteWeekChoice();
    weekSel.value = week;
    syncWeekNav(weekSel, current.weeks);
    let opened = false;
    renderWeek(week, statusEl, sectionsEl, (count) => {
      if (!opened && slug && count > 0) opened = openSlug(slug, false);
    });
  }
});

function applyWeeksFromListing(
  items: ListingItem[],
  route: RouteTarget | null | 'from-url'
): void {
  loadPhotos(items.some((x) => x.type === 'directory' && x.name === 'Photos'));
  diskWeeks = parseWeeksFromListing(items);
  weeksReady = true;
  showWeeks(route);
}

function start(keepSelection: boolean): void {
  const epoch = weekChoiceEpoch;
  setStatus(statusEl, 'Loading weeks…');

  const url = dirUrl(null);
  const route: RouteTarget | null | 'from-url' =
    keepSelection && current.mode === 'menu'
      ? { week: '', slug: null, menu: true }
      : keepSelection && current.mode === 'uncooked'
        ? { week: '', slug: null, uncooked: true }
        : keepSelection && current.week
          ? { week: current.week, slug: null }
          : 'from-url';
  getListing(url, (items) => {
    if (weekChoiceEpoch !== epoch) return;
    applyWeeksFromListing(items, route);
  })
    .catch((err: Error) => {
      setStatus(statusEl, 'Could not load the recipe folders (' + err.message + ').', true);
    });
}

weekSel.addEventListener('change', () => {
  noteWeekChoice();
  if (weekSel.value === MENU) renderMenu(statusEl, sectionsEl);
  else if (weekSel.value === UNCOOKED) renderUncooked(statusEl, sectionsEl);
  else renderWeek(weekSel.value, statusEl, sectionsEl);
  syncWeekNav(weekSel, current.weeks);
  window.scrollTo(0, 0);
});

$('menu-jump').addEventListener('click', () => {
  noteWeekChoice();
  weekSel.value = MENU;
  syncWeekNav(weekSel, current.weeks);
  renderMenu(statusEl, sectionsEl);
  window.scrollTo(0, 0);
});

bindWeekNav(weekPrev, weekNext, (name) => {
  noteWeekChoice();
  weekSel.value = name;
  syncWeekNav(weekSel, current.weeks);
  renderWeek(name, statusEl, sectionsEl);
  window.scrollTo(0, 0);
});

bindPullToRefresh(() => start(true), () => viewer.hidden);
bindWakeLock([$('viewer-wake') as HTMLButtonElement]);

const showCookedBtn = $('show-cooked') as HTMLButtonElement;

function syncShowCookedButton(): void {
  const on = loadShowCooked();
  const short = on ? 'Hide cooked' : 'Show cooked';
  const detail = on
    ? 'Hide recipes already marked cooked. Does not change what is cooked.'
    : 'Show recipes already marked cooked. Does not mark the week done.';
  showCookedBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  showCookedBtn.setAttribute('aria-label', detail);
  showCookedBtn.title = detail;
  showCookedBtn.classList.toggle('on', on);
  const label = showCookedBtn.querySelector('.btn-label');
  if (label) label.textContent = short;
}

showCookedBtn.addEventListener('click', () => {
  saveShowCooked(!loadShowCooked());
  syncShowCookedButton();
  if (current.mode === 'menu') renderMenu(statusEl, sectionsEl);
  else if (current.mode === 'uncooked') renderUncooked(statusEl, sectionsEl);
  else if (current.week) renderWeek(current.week, statusEl, sectionsEl);
});

initNotifications($('notify') as HTMLButtonElement, $('notify-note'));

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(() => {});
    });
  });
}

void initStoreSync({ onApplied: syncShowCookedButton, onMenus: applyPostedMenus }).finally(() => {
  syncShowCookedButton();
  start(false);
});
