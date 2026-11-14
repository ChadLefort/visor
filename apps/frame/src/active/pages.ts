import type { FrameCard, FrameEntity, FrameScreen } from '@visor/shared/frame';
import type { FrameCameras } from '@visor/shared/frame-camera';
import { packCards, tabCards } from '@visor/shared/frame-layout';

import { cardArea } from '../data/layout';

/**
 * A tab's pages as the frame shows them: the owner's as designed, or with a room picked its entity
 * and camera cards from every page, packed in order from the top left, onto more pages if they
 * spill. Weather, lists and the clock wait for All.
 */
export const shownPages = (
  screen: Pick<FrameScreen, 'pages'>,
  area: string | undefined,
  entities: readonly FrameEntity[],
  cameras?: FrameCameras,
): FrameCard[][] => {
  if (area === undefined) return screen.pages.map(({ cards }) => cards);

  const inArea = tabCards(screen).filter((card) => cardArea(card, entities, cameras) === area);

  return packCards(inArea).map(({ cards }) => cards);
};

/** A place in the tabs: a tab and its page, and how many pages each tab shows. */
type Place = { tab: number; page: number };

/**
 * Where a swipe goes: the next or previous page; past a tab's last page, the next tab's first;
 * before its first, the previous tab's last. Nothing past the first or last tab.
 */
export const swipeTo = (counts: readonly number[], at: Place, direction: 1 | -1) => {
  const page = at.page + direction;

  if (page >= 0 && page < (counts[at.tab] ?? 1)) return { tab: at.tab, page };

  const tab = at.tab + direction;

  if (tab < 0 || tab >= counts.length) return undefined;

  return { tab, page: direction > 0 ? 0 : (counts[tab] ?? 1) - 1 };
};

/**
 * What a view shows of the owner's tabs: its tab, or the first when that one's gone; that tab's
 * pages as shown with its room; and the page, kept to the ones there are.
 */
export const shownPage = (
  tabs: readonly FrameScreen[],
  view: { tab: string; page?: number },
  areas: Readonly<Record<string, string | undefined>>,
  entities: readonly FrameEntity[],
  cameras?: FrameCameras,
) => {
  const screen = tabs.find(({ id }) => id === view.tab) ?? tabs[0];
  const pages = screen ? shownPages(screen, areas[screen.id], entities, cameras) : [[]];
  const page = Math.min(Math.max(view.page ?? 0, 0), pages.length - 1);

  return { screen, pages, page, cards: pages[page] ?? [] };
};
