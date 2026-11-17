/** The Home detail screens there are. */
export type DetailKind =
  'light' | 'climate' | 'vacuum' | 'camera' | 'cover' | 'lock' | 'fan' | 'sensor' | 'media';

/**
 * Today's, Weather's and the servers' detail screens: a chat's conversation, an event, a to-do, the
 * weather or a server's charts.
 */
export type TodayDetailKind = 'chat' | 'event' | 'todo' | 'weather' | 'server';

/**
 * What the active frame shows: a page of a tab by its screen's id, or a Home detail screen for one
 * entity. A tab's first page is page 0.
 */
export type View =
  | {
      tab: string;
      page?: number;
      detail?: undefined;
      today?: { kind: TodayDetailKind; id: string };
      /** A smaller kind's sheet over the tab, by its entity's id. */
      sheet?: string;
      /** The quick controls over the tab. */
      quick?: boolean;
    }
  | {
      tab: string;
      page?: number;
      /** A light's screen also has the quick steps of the card that opened it. */
      detail: { kind: DetailKind; id: string; steps?: readonly number[] };
      today?: undefined;
      sheet?: undefined;
      quick?: undefined;
    };

const views = new Map<string, View>();

/**
 * The view of a tab's page, its first unless said, one object per tab and page, so the hidden
 * dashboard rendered with it needs no new render when a tap shows it.
 */
export const tabView = (id: string, page = 0): View => {
  const key = `${id}\n${page}`;
  const known = views.get(key);

  if (known) return known;

  const view = { tab: id, page };

  views.set(key, view);

  return view;
};
