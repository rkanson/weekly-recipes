import { current } from './state';
import type { WeekInfo } from './types';

let weekPrev: HTMLButtonElement | null = null;
let weekNext: HTMLButtonElement | null = null;

export function bindWeekNav(
  prev: HTMLButtonElement,
  next: HTMLButtonElement,
  onSelect: (weekName: string) => void
): void {
  weekPrev = prev;
  weekNext = next;
  prev.addEventListener('click', () => {
    const weeks = current.weeks;
    const idx = weeks.findIndex((w) => w.name === current.week);
    if (idx >= 0 && idx < weeks.length - 1) onSelect(weeks[idx + 1].name);
  });
  next.addEventListener('click', () => {
    const weeks = current.weeks;
    const idx = weeks.findIndex((w) => w.name === current.week);
    if (idx > 0) onSelect(weeks[idx - 1].name);
  });
}

export function syncWeekNav(weekSel: HTMLSelectElement, weeks: WeekInfo[]): void {
  if (!weekPrev || !weekNext) return;
  const name = weekSel.value || current.week;
  const idx = weeks.findIndex((w) => w.name === name);
  weekPrev.disabled = idx < 0 || idx >= weeks.length - 1;
  weekNext.disabled = idx <= 0;
}
