import type { CardItem, WeekInfo } from './types';

export const current = {
  week: null as string | null,
  /** Week grid, or every uncooked card across weeks. */
  mode: 'week' as 'week' | 'uncooked',
  weeks: [] as WeekInfo[],
  images: [] as CardItem[],
  token: 0
};
