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
}

export interface RouteTarget {
  week: string;
  slug: string | null;
}

export interface ResumeState {
  week: string;
  slug?: string | null;
}
