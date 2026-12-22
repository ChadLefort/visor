import { CHIPS_CELL } from '@visor/frame-shared/layout/cards';
import {
  CARD_LABELS,
  cardName,
  IDLE_SCREEN,
  idleLabel,
  NIGHT_SCREEN,
  screenCards,
  showingText,
  tabAreas,
} from '@visor/frame-shared/layout/editor';
import { centerOffset, tabCards } from '@visor/frame-shared/layout/layout';
import { FRAME_IDLE_AFTER_DEFAULT } from '@visor/frame-shared/wire/frame';
import type { FrameEntityCatalog, FrameSettingsView } from '@visor/frame-shared/wire/frame';
import type { FC } from 'react';

import { CardFace } from './CardFace';
import { useFrameEntities } from './frame-hooks';
import { FrameStage } from './FrameStage';
import { cardPlace } from './layout-editor';
import { firstPhoto } from './use-frame-stream';
import type { FrameLive } from './use-frame-stream';

type WallProps = { view: FrameSettingsView; live: FrameLive };

const Cards: FC<WallProps & { screen: string; catalog?: FrameEntityCatalog }> = ({
  view,
  live,
  screen,
  catalog,
}) => {
  const tab = view.layout.tabs.find((item) => item.id === screen);
  const chips = tab?.areaChips && tabAreas(tabCards(tab), catalog).length > 0;
  const cards = screenCards(view.layout, screen);
  const offset = tab?.center ? centerOffset(cards, 1) : { x: 0, y: 0 };

  return (
    <div className="frame-grid" data-chips={chips ? '' : undefined}>
      {cards.map((card) => {
        const option = catalog?.entities.find((item) => item.id === card.entity);

        return (
          <span
            key={card.id}
            className="frame-wall-card"
            style={cardPlace({ ...card, x: card.x + offset.x, y: card.y + offset.y })}
          >
            <CardFace
              card={chips ? { ...card, cell: CHIPS_CELL } : card}
              {...(option ? { option } : {})}
              name={card.title ?? cardName(card, catalog, CARD_LABELS)}
              live={live}
            />
          </span>
        );
      })}
    </div>
  );
};

const caption = (view: FrameSettingsView, screen: string, online: boolean) => {
  const first = view.layout.tabs[0]?.title ?? 'the first tab';

  if (!online) return `No frame is online. Idle, it shows photos; a tap shows ${first}.`;

  if (screen === IDLE_SCREEN) return `On the wall now: photos. A tap shows ${first}.`;

  if (screen === NIGHT_SCREEN) return 'On the wall now: the night clock.';

  const idle = view.layout.idleAfter ?? FRAME_IDLE_AFTER_DEFAULT;

  return idle
    ? `On the wall now: ${showingText(view.layout, screen)}. After ${idleLabel(idle)} without a touch, photos.`
    : `On the wall now: ${showingText(view.layout, screen)}. It stays until the photos button.`;
};

export const WallNow: FC<WallProps> = ({ view, live }) => {
  const catalog = useFrameEntities().data;
  const online = view.devices.find((device) => device.online);
  const asked = online?.showing ?? IDLE_SCREEN;

  const screen =
    asked === NIGHT_SCREEN || view.layout.tabs.some((tab) => tab.id === asked)
      ? asked
      : IDLE_SCREEN;

  const photo = firstPhoto(live);
  const idle = screen === IDLE_SCREEN;
  const tab = view.layout.tabs.find((item) => item.id === screen);
  const chips = tab?.areaChips ? tabAreas(tabCards(tab), catalog, view.layout.areaIcons) : [];

  return (
    <figure className="sp-wall" data-setting-id="frame.now">
      <div className="sp-wall-stage">
        <FrameStage
          {...(idle && photo ? { photo, panel: view.layout } : {})}
          {...(chips.length ? { chips } : {})}
          {...(idle
            ? {}
            : { tabs: view.layout.tabs.map((tab) => ({ ...tab, on: tab.id === screen })) })}
          {...(live.weather?.now ? { weather: live.weather.now } : {})}
          night={screen === NIGHT_SCREEN}
        >
          <Cards view={view} live={live} screen={screen} {...(catalog ? { catalog } : {})} />
        </FrameStage>
      </div>
      <figcaption className="sp-caption">
        <span className="sp-dot" data-online={online ? '' : undefined} />
        {caption(view, screen, Boolean(online))}
      </figcaption>
    </figure>
  );
};
