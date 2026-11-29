export type DetailKind =
  'light' | 'climate' | 'vacuum' | 'camera' | 'cover' | 'lock' | 'fan' | 'sensor' | 'media';

export type TodayDetailKind = 'chat' | 'event' | 'todo' | 'weather' | 'server';

export type View =
  | {
      tab: string;
      page?: number;
      detail?: undefined;
      today?: { kind: TodayDetailKind; id: string };
      sheet?: string;
      quick?: boolean;
    }
  | {
      tab: string;
      page?: number;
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
