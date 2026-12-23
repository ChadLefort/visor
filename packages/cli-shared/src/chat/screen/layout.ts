import type { ChatPane } from './store';

export type Size = { width: number; height: number };

type Panels = {
  sidebar?: boolean;
  details?: boolean;
  focused: boolean;
  pane: ChatPane;
  fresh: boolean;
};

export type PanelPlace = 'hidden' | 'beside' | 'over';

const SIDEBAR_WIDTH = 32;
const SIDEBAR_OPENS_AT = 150;
const SIDEBAR_FITS_AT = 112;
const DETAILS_OPEN_AT = 102;
const DETAILS_FIT_AT = 94;
const TALL = 26;
const ROOMY = 30;

const DOCK_ROWS = [
  { from: 36, rows: 7 },
  { from: TALL, rows: 5 },
];

const FEWEST_DOCK_ROWS = 3;
const NARROW = 60;

const detailsWidth = (width: number) => Math.min(44, Math.max(34, Math.floor(width * 0.28)));

export const sidebarFits = ({ width }: Size) => width >= SIDEBAR_FITS_AT;

export const chatLayout = (size: Size, { sidebar, details, focused, pane, fresh }: Panels) => {
  const { width, height } = size;

  const place = (panel: ChatPane, shown: boolean, fits: boolean): PanelPlace => {
    if (focused || !shown) return 'hidden';

    if (fits) return 'beside';

    return pane === panel ? 'over' : 'hidden';
  };

  const sidebarPlace = place(
    'sidebar',
    sidebar ?? (width >= SIDEBAR_OPENS_AT && !fresh),
    sidebarFits(size),
  );

  const chatWidth = width - 2 - (sidebarPlace === 'beside' ? SIDEBAR_WIDTH + 1 : 0);

  const detailsPlace = place(
    'details',
    !fresh && (details ?? chatWidth >= DETAILS_OPEN_AT),
    chatWidth >= DETAILS_FIT_AT,
  );

  const sidebarColumns = sidebarPlace === 'over' ? Math.min(36, width - 4) : SIDEBAR_WIDTH;
  const detailsColumns = detailsPlace === 'over' ? Math.min(48, width - 2) : detailsWidth(width);
  const columnWidth = chatWidth - (detailsPlace === 'beside' ? detailsColumns + 2 : 0);

  return {
    sidebar: sidebarPlace,
    details: detailsPlace,
    sidebarWidth: sidebarColumns,
    detailsWidth: detailsColumns,
    chatWidth,
    columnWidth,
    narrow: columnWidth < NARROW,
    tall: height >= TALL,
    roomy: height >= ROOMY,
    dockRows: DOCK_ROWS.find(({ from }) => height >= from)?.rows ?? FEWEST_DOCK_ROWS,
  };
};

export type ChatLayout = ReturnType<typeof chatLayout>;
