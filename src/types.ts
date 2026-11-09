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
  /** Listed in menu.json; the recipe card image is not in the week folder yet. */
  preview?: boolean;
}

export interface RouteTarget {
  week: string;
  slug: string | null;
  uncooked?: boolean;
  /** Posted meal plan from the API, across weeks. */
  menu?: boolean;
}

export interface MenuWeek {
  week: string;
  /** Card filenames the bot will generate, such as `Mon - Turkey Tacos.png`. */
  files: string[];
  /** Side line for a card filename, such as `with avocado and berries`. */
  details?: Record<string, string>;
}

export interface ResumeState {
  week: string;
  slug?: string | null;
  view?: 'uncooked' | 'menu';
}
