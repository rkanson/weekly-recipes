import type { CardItem, MenuWeek, WeekInfo } from './types';

export const current = {
  week: null as string | null,
  /** Week grid, every uncooked card, or the posted menu. */
  mode: 'week' as 'week' | 'uncooked' | 'menu',
  weeks: [] as WeekInfo[],
  /** Posted upcoming menus. A week here is shown before its folder exists. */
  menus: [] as MenuWeek[],
  images: [] as CardItem[],
  token: 0
};
