import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  DEFAULT_HOME_CARDS,
  type HomeCard,
  HomeCardKindSchema,
  keepUnshownCards,
} from '@visor/shared/home-cards';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { ChevronLeft } from 'lucide-react';
import { type FC, useRef } from 'react';
import * as z from 'zod/mini';

import { AuthGate } from '@/web/auth/AuthGate';
import { hiddenBy, useHomeCards, useSavedCards } from '@/web/home/home-layout';
import { SaveState } from '@/web/settings/frame/SaveState';
import { changesTo, SETTING_CHANGES, useSettingChanges } from '@/web/settings/setting-changes';
import { useSettings } from '@/web/settings/useSettings';
import { useViewsOff } from '@/web/views/useViews';

import { CardsPanel } from './CardsPanel';
import { CustomizeHomeSearchSchema } from './customize-search';
import { moveCard, placeCard, resizeCard, widenCard } from './home-edit';
import { HomePreview, type PreviewActions } from './HomePreview';
import { useKeepFocus } from './keep-focus';
import { PickedCardPanel } from './PickedCardPanel';
import '@/web/home/assets/home.css';
import '@/web/settings/assets/settings.css';
import '@/web/settings/frame/frame-settings.css';
import '@/web/settings/frame/screens.css';
import './customize-home.css';

// Settings' other switches save through the same changes, so the bar counts only Home's.
const homeCardsChange = changesTo('homeCards');

const same = (one: readonly HomeCard[], other: readonly HomeCard[]) =>
  JSON.stringify(one) === JSON.stringify(other);

type TopBarProps = { onReset?: () => void };

const TopBar: FC<TopBarProps> = ({ onReset }) => (
  <header className="se-bar">
    <Link to="/chat" className="button button-quiet se-back">
      <ChevronLeft size={18} aria-hidden="true" />
      Home
    </Link>
    <h1>Customize Home</h1>
    <span className="sb-spacer" />
    <SaveState saved="Saved. Home shows it now." changes={SETTING_CHANGES} only={homeCardsChange} />
    <Button className="button button-quiet" isDisabled={!onReset} onPress={onReset}>
      Reset
    </Button>
    <Link to="/chat" className="button">
      Done
    </Link>
  </header>
);

// The picked card, kept in the address so a reload keeps it; one Home no longer has is none.
const usePicked = (cards: readonly HomeCard[]) => {
  // Loose, since the Settings fixture mounts the page at the same path outside the app's routes.
  const search = z.parse(CustomizeHomeSearchSchema, useSearch({ strict: false }));
  const navigate = useNavigate({ from: '/settings/home' });
  const picked = cards.find((card) => card.id === search.card);

  const pick = (card: string | undefined) =>
    void navigate({ search: (previous) => ({ ...previous, card }), replace: true });

  return { picked, pick };
};

type Edits = {
  pick: (card: string | undefined) => void;
  /** Where focus goes once the change shows. */
  keep: ReturnType<typeof useKeepFocus>;
};

/**
 * Each change to Home's cards, saved at once, and only when it changes something, so an untouched
 * Home keeps following the default. Reset goes back to the default with Undo.
 */
const useHomeEdits = (cards: HomeCard[], { pick, keep }: Edits) => {
  const changes = useSettingChanges();
  const saved = useSavedCards();

  const save = (next: HomeCard[]) => {
    if (!same(next, cards))
      changes.set('homeCards', keepUnshownCards(next, saved), "save Home's cards");
  };

  const reset = () => {
    changes.set('homeCards', undefined, 'reset Home');
    pick(undefined);
    toast.show('Home is back to its first cards.', {
      action: {
        label: 'Undo',
        onPress: () =>
          changes.set('homeCards', keepUnshownCards(cards, saved), "put Home's cards back"),
      },
    });
  };

  const actions: PreviewActions = {
    onPick: pick,
    onMove: (id, by) => {
      const next = moveCard(cards, id, by);

      if (same(next, cards)) return;

      keep({ id });
      save(next);
    },
    onResize: (id, by) => save(resizeCard(cards, id, by)),
    onRemove: (id) => {
      keep({ index: cards.findIndex((card) => card.id === id) });
      pick(undefined);
      save(cards.filter((card) => card.id !== id));
    },
    onDrop: (kind, spot) => {
      const parsed = z.safeParse(HomeCardKindSchema, kind);

      if (!parsed.success) return;

      save(placeCard(cards, parsed.data, spot));
      pick(cards.find((card) => card.kind === parsed.data)?.id ?? parsed.data);
    },
  };

  return { save, reset, actions };
};

const Editor: FC = () => {
  const cards = useHomeCards();
  const off = useViewsOff();
  const grid = useRef<HTMLDivElement>(null);
  const keep = useKeepFocus(grid, cards.map((card) => card.id).join('\n'));
  const { picked, pick } = usePicked(cards);
  const { save, reset, actions } = useHomeEdits(cards, { pick, keep });

  return (
    <div className="se-page hb-page">
      <TopBar {...(same(cards, DEFAULT_HOME_CARDS) ? {} : { onReset: reset })} />
      <div className="se-body">
        <CardsPanel cards={cards} onAdd={(kind) => actions.onDrop(kind, undefined)} onPick={pick} />
        <main className="se-center hb-center" aria-label="Home">
          <HomePreview
            cards={cards}
            hiddenBy={(card) => hiddenBy(card, off)}
            picked={picked?.id}
            grid={grid}
            actions={actions}
          />
        </main>
        <PickedCardPanel
          card={picked}
          hidden={picked && hiddenBy(picked, off)}
          onWidth={(card, width) => save(widenCard(cards, card.id, width))}
          onRemove={(card) => actions.onRemove(card.id)}
        />
      </div>
    </div>
  );
};

// Home's cards read from the settings, which the page asks for itself when opened on its own.
const Loaded: FC = () => {
  const settings = useSettings();

  if (settings.data) return <Editor />;

  if (settings.error)
    return (
      <main className="se-page">
        <ErrorNotice retry={() => void settings.refetch()}>{errorText(settings.error)}</ErrorNotice>
      </main>
    );

  return (
    <div className="se-page hb-page" aria-busy="true">
      <TopBar />
    </div>
  );
};

/**
 * Customize Home: every card Home can show, Home's own cards as it lays them out to pick, drag and
 * size, and the picked card's width. Each change saves at once.
 */
export const CustomizeHome: FC = () => <AuthGate>{() => <Loaded />}</AuthGate>;
