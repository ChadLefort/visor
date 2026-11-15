import type { FrameHome, FrameScreen } from '@visor/shared/frame';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { tabCards } from '@visor/shared/frame-layout';
import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { ScreenGrid } from '../cards/ScreenGrid';
import { confirmCall } from '../data/actions';
import { cardAreas, useLayout } from '../data/layout';
import { NOTICE_MS, store, useFrame } from '../data/store';
import { HomeDetail } from '../home/HomeDetail';
import { HomeSheet } from '../home/HomeSheet';
import { useMinute } from '../time/clock';
import { clockText, dateText } from '../time/format';
import { ItemModal } from '../today/ItemModal';
import { TodayDetail } from '../today/TodayDetail';
import { conditionIcon, conditionTone, degrees, weatherSummary } from '../today/weather';
import { Icon } from '../ui/Icon';
import { OwnerIcon } from '../ui/OwnerIcon';
import { Sentinel } from '../ui/Sentinel';
import { Stale } from '../ui/Stale';
import { swipeDirection } from '../ui/swipe';
import { useModule } from '../useModule';
import { shownPage, shownPages, swipeTo } from './pages';
import { DashboardShown } from './shown';
import { tabView, type View } from './view';

import './active.css';

// The cards over the idle photos are the tab cards' parts, so they load with the dashboard's code
// rather than in a chunk of their own, sharing its styles.
export { Widgets } from '../idle/Widgets';

// And so do the voice screens, whose docked panel draws as those cards' panels do.
export { VoiceOverlay } from '../voice/VoiceOverlay';

/** The quick controls' sheet, from the dashboard's header. */
const loadQuick = () => import('../quick/QuickControls');

const HeaderClock = () => {
  const minute = useMinute();
  const weather = useFrame('today')?.weather;
  const now = new Date(minute);

  return (
    <>
      <div className="header-time">{clockText(now)}</div>
      <div className="header-date">
        <span className="strong">{dateText(now)}</span>
        {weather && (
          <span className="header-weather">
            <span className={conditionTone(weather)}>
              <Icon name={conditionIcon(weather)} size={18} />
            </span>
            {degrees(weather.temperature)}, {weatherSummary(weather)}
          </span>
        )}
      </div>
    </>
  );
};

type FrameArea = FrameHome['areas'][number];

// Every room at once.
const ALL_ICON: FrameIconName = 'layout-grid';

/**
 * Home Assistant's areas of a screen's entity cards, as chips that filter them, each with its icon
 * before its name in the chip's color, so the picked one's turns accent.
 */
const AreaChips = ({
  areas,
  area,
  onArea,
}: {
  areas: readonly FrameArea[];
  area: string | undefined;
  onArea: (area: string | undefined) => void;
}) => (
  <div className="chips chips-row" role="group" aria-label="Rooms">
    {[{ id: undefined, name: 'All', icon: ALL_ICON }, ...areas].map((item) => (
      <button
        key={item.id ?? 'all'}
        type="button"
        className={area === item.id ? 'chip is-on' : 'chip'}
        aria-pressed={area === item.id}
        onClick={() => onArea(item.id)}
      >
        {item.icon && <OwnerIcon name={item.icon} size={16} />}
        {item.name}
      </button>
    ))}
  </div>
);

type HeaderProps = Props & { tabs: readonly FrameScreen[]; page: number };

// The quick controls' button while their sheet is open, as a chosen segment looks.
const QUICK_OPEN = {
  borderColor: 'var(--accent-border)',
  background: 'var(--accent-soft)',
  color: 'var(--accent)',
};

const Header = ({ view, onView, onIdle, tabs, page }: HeaderProps) => (
  <header className="header">
    <Sentinel size={64} />
    <HeaderClock />
    {tabs.length > 1 && (
      <nav className="segments" aria-label="Views">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={view.tab === tab.id ? 'segment is-on' : 'segment'}
            aria-current={view.tab === tab.id ? 'page' : undefined}
            onClick={() => onView(tabView(tab.id))}
          >
            {tab.icon && <OwnerIcon name={tab.icon} size={20} />}
            {tab.title}
          </button>
        ))}
      </nav>
    )}
    <div className="header-stale">
      <Stale />
    </div>
    <button
      type="button"
      className="icon-button"
      aria-label="Quick controls"
      aria-expanded={view.quick === true}
      style={view.quick ? QUICK_OPEN : undefined}
      onClick={() =>
        onView(view.quick ? tabView(view.tab, page) : { tab: view.tab, page, quick: true })
      }
    >
      <Icon name="settings" />
    </button>
    <button type="button" className="icon-button" aria-label="Back to photos" onClick={onIdle}>
      <Icon name="photos" />
    </button>
  </header>
);

/** The last thing that failed, for a few seconds. */
const Notice = () => {
  const notice = useFrame('notice');

  useEffect(() => {
    if (!notice) return undefined;

    const timer = setTimeout(() => {
      if (store.get('notice') === notice) store.set('notice', undefined);
    }, NOTICE_MS);

    return () => clearTimeout(timer);
  }, [notice]);

  return notice ? (
    <div className="notice" role="alert">
      {notice.text}
    </div>
  ) : null;
};

/**
 * Asks before a lock, a garage door or an alarm changes, as a modal dialog on a darker tint with no
 * blur. The dialog itself draws the tint, as WebView 106's `::backdrop` can't read the theme's
 * custom properties.
 */
const ConfirmDialog = () => {
  const confirm = useFrame('confirm');
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const shown = useContext(DashboardShown);

  useEffect(() => {
    if (!confirm || !dialog.current) return undefined;

    const opened = dialog.current;

    // A modal opened in the hidden dashboard would take every touch the photos should get.
    if (!shown) {
      void confirmCall(false);

      return undefined;
    }

    if (!opened.open) opened.showModal();

    cancel.current?.focus();

    return () => opened.close();
  }, [confirm, shown]);

  if (!confirm) return null;

  return (
    <dialog
      ref={dialog}
      className="scrim"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      onCancel={(event) => {
        event.preventDefault();
        void confirmCall(false);
      }}
    >
      <div className="dialog has-dim">
        <h2 id="confirm-title">{confirm.title}</h2>
        <p id="confirm-body">{confirm.body}</p>
        <div className="dialog-actions">
          <button
            ref={cancel}
            type="button"
            className="button"
            onClick={() => void confirmCall(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button is-primary"
            onClick={() => void confirmCall(true)}
          >
            {confirm.label}
          </button>
        </div>
      </div>
    </dialog>
  );
};

type Props = {
  view: View;
  /** False while the dashboard waits, mounted, under the photos. */
  shown: boolean;
  onView: (view: View) => void;
  onIdle: () => void;
};

/** The current tab's pages as dots under the header, the shown one in accent. */
const PageDots = ({ count, page, chips }: { count: number; page: number; chips: boolean }) => (
  <div
    className={chips ? 'page-dots is-under-chips' : 'page-dots'}
    role="img"
    aria-label={`Page ${page + 1} of ${count}`}
  >
    {Array.from({ length: count }, (_, index) => (
      <span key={index} className={index === page ? 'page-dot is-on' : 'page-dot'} />
    ))}
  </div>
);

/**
 * A sideways swipe over the cards: the next or previous page, or tab. A drag on a slider or the
 * dial never counts, and a swipe never taps the card it ended on.
 */
const usePageSwipe = (onSwipe: (direction: 1 | -1) => void) => {
  const start = useRef<{ id: number; x: number; y: number }>(undefined);
  const swiped = useRef(false);

  return {
    onPointerDown: (event: PointerEvent) => {
      const control = event.target instanceof Element && event.target.closest(DRAGS);

      swiped.current = false;
      start.current =
        event.isPrimary && !control
          ? { id: event.pointerId, x: event.clientX, y: event.clientY }
          : undefined;
    },
    onPointerUp: (event: PointerEvent) => {
      const from = start.current;

      start.current = undefined;

      if (!from || from.id !== event.pointerId) return;

      const direction = swipeDirection(event.clientX - from.x, event.clientY - from.y);

      if (!direction) return;

      swiped.current = true;
      onSwipe(direction);
    },
    onPointerCancel: () => {
      start.current = undefined;
    },
    onClickCapture: (event: MouseEvent) => {
      if (!swiped.current) return;

      swiped.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
};

/** One page of cards; one reached by a swipe slides in from the side it came from. */
const Page = ({ from, children }: { from?: 1 | -1; children: ReactNode }) => (
  <div
    className={from === undefined ? 'page' : `page ${from > 0 ? 'is-from-right' : 'is-from-left'}`}
  >
    {children}
  </div>
);

// What a finger drags rather than swipes: brightness tracks and bars, and the dial.
const DRAGS = '.light-track, .level, .dial-area';

/**
 * What a view opens: a full screen in place of the tab (Home's, a chat's, the weather or a
 * server), or an event's, a to-do's or a smaller kind's card over it.
 */
const opened = ({ detail, today, sheet }: View) => {
  if (sheet !== undefined) return { sheet } as const;

  if (today?.kind === 'event' || today?.kind === 'todo')
    return { modal: { kind: today.kind, id: today.id } } as const;

  if (today?.kind === 'chat' || today?.kind === 'weather' || today?.kind === 'server')
    return { screen: { kind: today.kind, id: today.id } } as const;

  return detail ? ({ home: detail } as const) : {};
};

/** Whether a view shows a full screen in place of the tab. */
const fullScreen = (view: View) => {
  const { home, screen } = opened(view);

  return home !== undefined || screen !== undefined;
};

/**
 * An event's, a to-do's or a smaller kind's card over the tab; closing it comes back to the page it
 * opened on.
 */
const Modal = ({
  view,
  page,
  onView,
}: {
  view: View;
  page: number;
  onView: (view: View) => void;
}) => {
  const { modal, sheet } = opened(view);
  const close = () => onView(tabView(view.tab, page));

  if (sheet !== undefined) return <HomeSheet id={sheet} onClose={close} />;

  return modal ? (
    <ItemModal
      detail={modal}
      onClose={close}
      onChat={(key) => onView({ tab: view.tab, today: { kind: 'chat', id: key } })}
    />
  ) : null;
};

/** A detail screen in place of the tab, going back to it. */
const Detail = ({
  view,
  title = 'Today',
  onView,
}: {
  view: View;
  title?: string;
  onView: (view: View) => void;
}) => {
  const back = () => onView(tabView(view.tab));
  const { home, screen } = opened(view);

  if (home)
    return (
      <HomeDetail
        detail={home}
        onBack={back}
        onOpen={(detail) => onView({ tab: view.tab, detail })}
      />
    );

  return screen ? <TodayDetail detail={screen} back={`Back to ${title}`} onBack={back} /> : null;
};

/**
 * The frame once touched: the owner's tabs, each a page of 16 by 10 cards under the header at a
 * time, swiped through page by page and on to the next tab, and Home's detail screens. A tab the
 * owner has since removed gives way to the first one. A picked room packs its cards from every
 * page of the tab.
 */
export const Active = (props: Props) => {
  const layout = useLayout();
  const home = useFrame('home');
  const [areas, setAreas] = useState<Record<string, string | undefined>>({});
  // The page a swipe moved to and from which side, the one page that slides in.
  const [slide, setSlide] = useState<{ key: string; from: 1 | -1 }>();
  const { tabs } = layout;
  const entities = home?.entities ?? [];
  const cameras = useFrame('cameras');
  const { screen, pages, page, cards } = shownPage(tabs, props.view, areas, entities, cameras);
  const view = screen && screen.id !== props.view.tab ? tabView(screen.id) : props.view;
  const area = screen ? areas[screen.id] : undefined;
  const shown = `${view.tab}/${page}/${area ?? ''}`;

  const chipAreas = screen?.areaChips
    ? cardAreas(tabCards(screen), entities, cameras, home?.areas ?? [])
    : [];

  // A room picked shows the tab's first page of its packed cards.
  const pick = (next?: string) => {
    if (!screen) return;

    setAreas((current) => ({ ...current, [screen.id]: next }));
    props.onView(tabView(screen.id));
  };

  const chips = chipAreas.length ? { areas: chipAreas, area, onArea: pick } : undefined;
  const quick = useModule(loadQuick, view.quick === true);
  // A card's detail keeps the page it was opened from, so closing it comes back there.
  const open = (next: View) => props.onView({ ...next, page });

  const swipe = usePageSwipe((direction) => {
    const counts = tabs.map((tab) => shownPages(tab, areas[tab.id], entities, cameras).length);
    const to = swipeTo(counts, { tab: tabs.indexOf(screen ?? tabs[0]), page }, direction);
    const tab = to && tabs[to.tab];

    if (!to || !tab) return;

    setSlide({ key: `${tab.id}/${to.page}/${areas[tab.id] ?? ''}`, from: direction });
    props.onView(tabView(tab.id, to.page));
  });

  return (
    <DashboardShown value={props.shown}>
      <div className="active">
        {fullScreen(view) ? (
          <Detail view={view} title={screen?.title} onView={props.onView} />
        ) : (
          <>
            <Header {...props} view={view} tabs={tabs} page={page} />
            {/* In their own row under the header, as frame-native draws them; the cards fit below. */}
            {chips && <AreaChips {...chips} />}
            {pages.length > 1 && (
              <PageDots count={pages.length} page={page} chips={chips !== undefined} />
            )}
            <div className="pages" {...swipe}>
              <Page key={shown} from={slide?.key === shown ? slide.from : undefined}>
                <ScreenGrid
                  cards={cards}
                  chips={chips !== undefined}
                  center={screen?.center === true}
                  tab={view.tab}
                  onView={open}
                />
              </Page>
            </div>
          </>
        )}
        <Modal view={view} page={page} onView={props.onView} />
        {view.quick && quick && (
          <quick.QuickControls
            onClose={() => props.onView(tabView(view.tab, page))}
            onNightNow={() => {
              store.set('nightNow', true);
              props.onIdle();
            }}
          />
        )}
        <Notice />
        <ConfirmDialog />
      </div>
    </DashboardShown>
  );
};
