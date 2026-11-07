import type { CardItem, MenuWeek, WeekInfo } from './types';

export const current = {
  week: null as string | null,
  /** Week grid, or every uncooked card across weeks. */
  mode: 'week' as 'week' | 'uncooked',
  weeks: [] as WeekInfo[],
  /** Posted upcoming menus. A week here is shown before its folder exists. */
  menus: [] as MenuWeek[],
  images: [] as CardItem[],
  token: 0
};
