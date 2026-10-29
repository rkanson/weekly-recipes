import { UNCOOKED } from './config';
import { loadShowCooked, saveShowCooked } from './cooked';
import { $ } from './dom';
import { dirUrl, getListing } from './listing';
import { loadPhotos } from './photos';
import { bindOpenViewer, populateWeeks, renderUncooked, renderWeek, setStatus } from './render';
import { routeFromUrl } from './routing';
import { openViewer } from './viewer';
import { parseWeeksFromListing } from './weeks';
import { bindWeekNav } from './week-nav';
import { initViewer } from './viewer';
import { bindPullToRefresh } from './ptr';
import { initStoreSync } from './store-sync';
import { bindWakeLock } from './wake';
import { current } from './state';
import { syncWeekNav } from './week-nav';
import type { ListingItem, RouteTarget } from './types';
import { openSlug } from './render';

const weekSel = $('week') as HTMLSelectElement;
const statusEl = $('status');
const sectionsEl = $('sections');
const viewer = $('viewer');
const weekPrev = $('week-prev') as HTMLButtonElement;
const weekNext = $('week-next') as HTMLButtonElement;

let weekChoiceEpoch = 0;
function noteWeekChoice(): void {
  weekChoiceEpoch++;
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
  const weeks = parseWeeksFromListing(items);
  current.weeks = weeks;
  const resolved = route === 'from-url' ? routeFromUrl() : route;
  populateWeeks(weeks, weekSel, statusEl, sectionsEl, resolved);
}

function start(keepSelection: boolean): void {
  const epoch = weekChoiceEpoch;
  document.body.classList.add('refreshing');
  setStatus(statusEl, 'Loading weeks…');

  const url = dirUrl(null);
  const route: RouteTarget | null | 'from-url' =
    keepSelection && current.mode === 'uncooked'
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
    })
    .finally(() => document.body.classList.remove('refreshing'));
}

weekSel.addEventListener('change', () => {
  noteWeekChoice();
  if (weekSel.value === UNCOOKED) renderUncooked(statusEl, sectionsEl);
  else renderWeek(weekSel.value, statusEl, sectionsEl);
  syncWeekNav(weekSel, current.weeks);
  window.scrollTo(0, 0);
});

bindWeekNav(weekPrev, weekNext, (name) => {
  noteWeekChoice();
  weekSel.value = name;
  syncWeekNav(weekSel, current.weeks);
  renderWeek(name, statusEl, sectionsEl);
  window.scrollTo(0, 0);
});

$('refresh').addEventListener('click', () => start(true));

bindPullToRefresh(() => start(true), () => viewer.hidden);
bindWakeLock([$('wake') as HTMLButtonElement, $('viewer-wake') as HTMLButtonElement]);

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
  if (current.mode === 'uncooked') renderUncooked(statusEl, sectionsEl);
  else if (current.week) renderWeek(current.week, statusEl, sectionsEl);
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(() => {});
    });
  });
}

void initStoreSync({ onApplied: syncShowCookedButton }).finally(() => {
  syncShowCookedButton();
  start(false);
});
