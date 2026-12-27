import { packCards, tabCards } from '@visor/frame-shared/layout/layout';
import type { FrameCameras } from '@visor/frame-shared/wire/camera';
import type { FrameCard, FrameEntity, FrameScreen } from '@visor/frame-shared/wire/frame';

import { cardArea } from '../data/layout';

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

type Place = { tab: number; page: number };

export const swipeTo = (counts: readonly number[], at: Place, direction: 1 | -1) => {
  const page = at.page + direction;

  if (page >= 0 && page < (counts[at.tab] ?? 1)) return { tab: at.tab, page };

  const tab = at.tab + direction;

  if (tab < 0 || tab >= counts.length) return undefined;

  return { tab, page: direction > 0 ? 0 : (counts[tab] ?? 1) - 1 };
};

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
