export interface ListingItem {
  type: string;
  name: string;
  mtime?: string;
}

export interface WeekInfo {
  name: string;
  date: number;
  iso: string | null;
  dated: boolean;
  mtime: number;
}

export interface CardItem {
  name: string;
  src: string;
  caption: string;
  slug: string;
  slugAliases: string[];
  /** Week folder this card was loaded from. */
  week: string;
  /** Filenames merged into this tile (same dish in one section). */
  dishFiles: string[];
}

export interface RouteTarget {
  week: string;
  slug: string | null;
  uncooked?: boolean;
}

export interface ResumeState {
  week: string;
  slug?: string | null;
  view?: 'uncooked';
}
