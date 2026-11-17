import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  type FrameCard,
  type FrameCardKind,
  FrameCardKindSchema,
  type FrameEntityCatalog,
  type FrameLayout,
  type FrameScreen,
  type FrameSettingsView,
} from '@visor/shared/frame';
import { packCards, tabCards } from '@visor/shared/frame-layout';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ChevronLeft } from 'lucide-react';
import { type FC, useState } from 'react';
import * as z from 'zod/mini';

import { AuthGate } from '@/web/auth/AuthGate';

import { AddPanel } from './AddPanel';
import { useFrameEntities } from './frame-hooks';
import { FRAME_CHANGES, useFrameChange, useShownFrame } from './frame-save';
import { FrameStage } from './FrameStage';
import { GridEditor } from './GridEditor';
import {
  addCard,
  addTab,
  CARD_LABELS,
  cardName,
  dropCard,
  IDLE_SCREEN,
  nextSystem,
  NIGHT_SCREEN,
  screenCards,
  tabAreas,
  withCards,
} from './layout-editor';
import { PickedPanel } from './PickedPanel';
import { SaveState } from './SaveState';
import { ScreensSearchSchema } from './screens-search';
import { ScreensSkeleton } from './ScreensSkeleton';
import { ScreenStrip } from './ScreenStrip';
import { firstPhoto, type FrameLive, useFrameStream } from './use-frame-stream';
import '@/web/settings/assets/settings.css';
import './frame-settings.css';
import './screens.css';

const screenName = (layout: FrameLayout, screen: string) =>
  screen === IDLE_SCREEN
    ? 'Photos'
    : (layout.tabs.find((tab) => tab.id === screen)?.title ?? 'Night');

const TopBar: FC = () => (
  <header className="se-bar">
    <Link
      to="/settings/$section"
      params={{ section: 'frame' }}
      className="button button-quiet se-back"
    >
      <ChevronLeft size={18} aria-hidden="true" />
      Frame
    </Link>
    <h1>Screens</h1>
    <span className="sb-spacer" />
    <SaveState saved="Saved. The frame shows it now." changes={FRAME_CHANGES} />
    <Link to="/settings/$section" params={{ section: 'frame' }} className="button">
      Done
    </Link>
  </header>
);

type CenterProps = {
  view: FrameSettingsView;
  screen: string;
  page: number;
  live: FrameLive;
  picked: string | undefined;
  onPick: (card: string | undefined) => void;
  onLayout: (layout: FrameLayout, text: string) => void;
  onDrop: (kind: string, cell: { x: number; y: number }) => void;
};

// The picked screen as the frame draws it, at its real size scaled to fit.
const Center: FC<CenterProps> = (props) => {
  const { view, screen, page, live, picked, onPick, onLayout, onDrop } = props;
  const { layout } = view;
  const catalog = useFrameEntities().data;
  const photo = firstPhoto(live);
  const name = screenName(layout, screen);
  const [area, setArea] = useState<string>();
  const tab = layout.tabs.find((item) => item.id === screen);
  const cards = screenCards(layout, screen, page);
  const packed = tab && area ? roomCards(tab, area, catalog) : undefined;

  if (screen === NIGHT_SCREEN)
    return (
      <section className="se-center" aria-label="Night on the frame">
        <FrameStage night>{null}</FrameStage>
        <p className="se-note">At night the frame shows only a dim clock.</p>
      </section>
    );

  return (
    <section className="se-center" aria-label={`${name} on the frame`}>
      <GridEditor
        cards={packed ?? cards}
        idle={screen === IDLE_SCREEN}
        center={tab?.center === true}
        catalog={catalog}
        live={live}
        tabs={layout.tabs.map((tab) => ({ ...tab, on: tab.id === screen }))}
        chips={tab?.areaChips ? tabAreas(tabCards(tab), catalog, layout.areaIcons) : []}
        area={area}
        onArea={setArea}
        {...(photo ? { photo } : {})}
        panel={layout}
        picked={picked}
        onPick={onPick}
        onChange={(next) => {
          const moved = next.find((card) => !cards.includes(card));

          const label = moved
            ? (moved.title ?? cardName(moved, catalog, CARD_LABELS, live.servers?.systems))
            : 'the card';

          onLayout(withCards(layout, screen, next, page), `Moved ${label}.`);
        }}
        onRemove={(id) =>
          onLayout(
            withCards(
              layout,
              screen,
              cards.filter((card) => card.id !== id),
              page,
            ),
            `Removed a card from ${name}.`,
          )
        }
        onDrop={onDrop}
        // A room's cards show as the frame packs them, so they're placed there, not here.
        disabled={Boolean(packed)}
      />
      {packed && (
        <p className="se-note">
          This is how the frame packs this room's cards. Pick All to move them.
        </p>
      )}
      <p className="se-note se-hint-keys">
        Drag a card to move it, or its corner to resize it. Arrow keys move the picked card, Shift
        and arrows resize it.
      </p>
      <p className="se-note se-hint-touch">Drag a card to move it, or its corner to resize it.</p>
    </section>
  );
};

// A room's cards as the frame shows them once its chip is picked: only that room's device and
// camera cards, in reading order, packed from the top left with no gaps; the first page of them.
const roomCards = (tab: FrameScreen, area: string, catalog: FrameEntityCatalog | undefined) => {
  const areaOf = (card: FrameCard) =>
    catalog?.entities.find((entity) => entity.id === card.entity)?.area;

  const shown = tabCards(tab).filter((card) => Boolean(card.entity) && areaOf(card) === area);

  return packCards(shown)[0]?.cards ?? [];
};

type AddOptions = {
  layout: FrameLayout;
  screen: string;
  page: number;
  cards: FrameCard[];
  catalog: FrameEntityCatalog | undefined;
  /** Beszel's systems, for a server card's system. */
  systems: readonly { id: string; name: string }[];
  onLayout: (layout: FrameLayout, text: string) => void;
  onAdded: (id: string) => void;
};

// Adds a card to the shown page: where it was dropped when it fits there, else the first free spot.
const useAddCard = (options: AddOptions) => {
  const { layout, screen, page, cards, catalog, systems, onLayout, onAdded } = options;

  const idle = screen === IDLE_SCREEN;
  const tab = layout.tabs.find((item) => item.id === screen);

  return (what: { kind: FrameCardKind; entity?: string }, cell?: { x: number; y: number }) => {
    // A server card shows the first system the tab doesn't show yet.
    const system =
      what.kind === 'server' ? nextSystem(systems, tab ? tabCards(tab) : cards) : undefined;

    const card = addCard(cards, { ...what, ...(system ? { system } : {}) }, idle);

    if (!card || (what.kind === 'server' && !system)) return;

    const label = cardName(card, catalog, CARD_LABELS, systems);

    // Where it was dropped when it fits there, else the first free spot.
    const there = cell && dropCard(cards, card, cell, { idle, center: Boolean(tab?.center) });

    onLayout(
      withCards(layout, screen, [...cards, there ?? card], page),
      `Added ${label} to ${screenName(layout, screen)}.`,
    );
    onAdded(card.id);
  };
};

type Place = { screen?: string; page?: number; card?: string };

// Where the editor is: the screen, its page and the picked card, kept in the address so a reload
// stays put. The screen is always one that exists, and the page one the tab has.
const usePlace = (layout: FrameLayout) => {
  // Loose, since the Settings fixture mounts the editor at the same path outside the app's routes.
  // Parsed again here, because the router keeps a value its schema dropped from the address.
  const search: Place = z.parse(ScreensSearchSchema, useSearch({ strict: false }));
  const navigate = useNavigate({ from: '/settings/frame/screens' });
  const asked = search.screen ?? layout.tabs[0]?.id ?? IDLE_SCREEN;

  const screen =
    asked === IDLE_SCREEN || asked === NIGHT_SCREEN || layout.tabs.some((tab) => tab.id === asked)
      ? asked
      : IDLE_SCREEN;

  const tab = layout.tabs.find((item) => item.id === screen);
  const page = Math.min(search.page ?? 0, (tab?.pages.length ?? 1) - 1);
  const picked = search.card;

  const go = (next: Place) =>
    void navigate({
      search: (previous) => ({ ...previous, ...next }),
      replace: true,
    });

  const setPicked = (card: string | undefined) => go({ card });

  // A card on another page of the tab, picked from Devices, shows its page.
  const pick = (id: string) => {
    const at = tab?.pages.findIndex((item) => item.cards.some((card) => card.id === id)) ?? -1;

    go({ card: id, ...(at >= 0 ? { page: at || undefined } : {}) });
  };

  // Another screen or page starts with nothing picked.
  const show = (next: string, nextPage = 0) =>
    go({ screen: next, page: nextPage || undefined, card: undefined });

  const setPage = (next: number) => go({ page: next || undefined, card: undefined });

  return { screen, page, picked, tab, pick, setPicked, show, setPage };
};

type StripProps = {
  view: FrameSettingsView;
  place: ReturnType<typeof usePlace>;
  photo: string | undefined;
  onLayout: (layout: FrameLayout, text: string) => void;
};

// The screens in order, picking one shows it; a new tab is picked as it's added.
const Strip: FC<StripProps> = ({ view, place, photo, onLayout }) => {
  const { layout } = view;
  const { screen, page, show } = place;

  return (
    <ScreenStrip
      layout={layout}
      night={view.night}
      {...(photo ? { photo } : {})}
      screen={screen}
      page={page}
      onScreen={show}
      onLayout={onLayout}
      onAdd={() => {
        const next = addTab(layout);
        const tab = next.tabs.at(-1);

        onLayout(next, 'Added a tab.');

        if (tab) show(tab.id);
      }}
    />
  );
};

const Editor: FC<{ view: FrameSettingsView }> = ({ view }) => {
  const { layout } = view;
  // A slider's look while it moves, for the preview, before it saves.
  const [draft, setDraft] = useState<FrameLayout>();
  const place = usePlace(layout);
  const { screen, page, setPage, picked, setPicked, tab, pick } = place;
  const change = useFrameChange();
  const catalog = useFrameEntities().data;
  const live = useFrameStream();
  const photo = firstPhoto(live);

  const idle = screen === IDLE_SCREEN;
  const cards = screenCards(layout, screen, page);
  const pickedCard = cards.find((card) => card.id === picked);

  const onLayout = (next: FrameLayout, text: string) => change({ layout: next }, text);

  const systems = live.servers?.systems ?? [];

  const add = useAddCard({
    layout,
    screen,
    page,
    cards,
    catalog,
    systems,
    onLayout,
    onAdded: setPicked,
  });

  return (
    <div className="se-page">
      <TopBar />
      <Strip view={view} place={place} photo={photo} onLayout={onLayout} />
      <div className="se-body">
        <AddPanel
          screen={screen}
          title={screenName(layout, screen)}
          cards={cards}
          placed={tab ? tabCards(tab) : cards}
          idle={idle}
          servers={systems.length > 0}
          {...(catalog ? { catalog } : {})}
          onAdd={(what) => add(what)}
          onPick={pick}
        />
        <Center
          key={screen}
          view={draft ? { ...view, layout: draft } : view}
          screen={screen}
          page={page}
          live={live}
          picked={picked}
          onPick={setPicked}
          onLayout={onLayout}
          onDrop={(kind, cell) => {
            const dropped = z.safeParse(FrameCardKindSchema, kind);

            if (dropped.success && dropped.data !== 'entity' && dropped.data !== 'camera')
              add({ kind: dropped.data }, cell);
          }}
        />
        <PickedPanel
          layout={layout}
          screen={screen}
          page={page}
          onPage={setPage}
          {...(pickedCard ? { card: pickedCard } : {})}
          {...(catalog ? { catalog } : {})}
          systems={systems}
          onLayout={onLayout}
          onPicked={setPicked}
          onDraft={setDraft}
        />
      </div>
    </div>
  );
};

const Loaded: FC = () => {
  const { settings, view } = useShownFrame();

  if (view) return <Editor view={view} />;

  if (settings.error)
    return (
      <main className="se-page">
        <ErrorNotice retry={() => void settings.refetch()}>{errorText(settings.error)}</ErrorNotice>
      </main>
    );

  return <ScreensSkeleton bar={<TopBar />} />;
};

/**
 * Edit screens: the frame's screens in a strip, the picked one drawn as the frame draws it with
 * cards and devices to add beside it, and one panel for whatever is picked. Each change saves.
 */
export const ScreensPage: FC = () => <AuthGate>{() => <Loaded />}</AuthGate>;
