import { clockText } from '@visor/frame-shared/devices/format';
import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import { tabCards } from '@visor/frame-shared/layout/layout';
import { FRAME_NOTICE_MS } from '@visor/frame-shared/wire/frame';
import type { FrameHome, FrameScreen } from '@visor/frame-shared/wire/frame';
import { useContext, useEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent, ReactNode } from 'react';

import { ScreenGrid } from '../cards/ScreenGrid';
import { confirmCall } from '../data/actions';
import { cardAreas, useLayout } from '../data/layout';
import { store, useFrame } from '../data/store';
import { HomeDetail } from '../home/HomeDetail';
import { HomeSheet } from '../home/HomeSheet';
import { useMinute } from '../time/clock';
import { dateText } from '../time/format';
import { ItemModal } from '../today/ItemModal';
import { TodayDetail } from '../today/TodayDetail';
import { conditionIcon, conditionTone, degrees, weatherSummary } from '../today/weather';
import { Icon } from '../ui/Icon';
import { Mascot } from '../ui/Mascot';
import { OwnerIcon } from '../ui/OwnerIcon';
import { Stale } from '../ui/Stale';
import { useSwipe } from '../ui/swipe';
import { useModule } from '../useModule';
import { shownPage, shownPages, swipeTo } from './pages';
import { DashboardShown } from './shown';
import { tabView } from './view';
import type { View } from './view';

import './active.css';

// The cards over the idle photos are the tab cards' parts, so they load with the dashboard's code
// rather than in a chunk of their own, sharing its styles.
export { Widgets } from '../idle/Widgets';

// And so do the voice screens, whose docked panel draws as those cards' panels do.
export { VoiceOverlay } from '../voice/VoiceOverlay';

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

const ALL_ICON: FrameIconName = 'layout-grid';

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

const QUICK_OPEN = {
  borderColor: 'var(--accent-border)',
  background: 'var(--accent-soft)',
  color: 'var(--accent)',
};

const Header = ({ view, onView, onIdle, tabs, page }: HeaderProps) => (
  <header className="header">
    <Mascot size={64} />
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

const Notice = () => {
  const notice = useFrame('notice');

  useEffect(() => {
    if (!notice) return undefined;

    const timer = setTimeout(() => {
      if (store.get('notice') === notice) store.set('notice', undefined);
    }, FRAME_NOTICE_MS);

    return () => clearTimeout(timer);
  }, [notice]);

  return notice ? (
    <div className="notice" role="alert">
      {notice.text}
    </div>
  ) : null;
};

/** The dialog draws its own backdrop tint because WebView 106's `::backdrop` cannot read theme custom properties. */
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
  shown: boolean;
  onView: (view: View) => void;
  onIdle: () => void;
};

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

const usePageSwipe = (onSwipe: (direction: 1 | -1) => void) => {
  const swiped = useRef(false);

  const swipe = useSwipe(
    (direction) => {
      swiped.current = true;
      onSwipe(direction);
    },
    (event) => !(event.target instanceof Element && event.target.closest(DRAGS)),
  );

  return {
    ...swipe,
    onPointerDown: (event: PointerEvent) => {
      swiped.current = false;
      swipe.onPointerDown(event);
    },
    onClickCapture: (event: MouseEvent) => {
      if (!swiped.current) return;

      swiped.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
};

const Page = ({ from, children }: { from?: 1 | -1; children: ReactNode }) => (
  <div
    className={from === undefined ? 'page' : `page ${from > 0 ? 'is-from-right' : 'is-from-left'}`}
  >
    {children}
  </div>
);

const DRAGS = '.light-track, .level, .dial-area';

const opened = ({ detail, today, sheet }: View) => {
  if (sheet !== undefined) return { sheet } as const;

  if (today?.kind === 'event' || today?.kind === 'todo') {
    return { modal: { kind: today.kind, id: today.id } } as const;
  }

  if (today?.kind === 'chat' || today?.kind === 'weather' || today?.kind === 'server') {
    return { screen: { kind: today.kind, id: today.id } } as const;
  }

  return detail ? ({ home: detail } as const) : {};
};

const fullScreen = (view: View) => {
  const { home, screen } = opened(view);

  return home !== undefined || screen !== undefined;
};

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

  if (home) {
    return (
      <HomeDetail
        detail={home}
        onBack={back}
        onOpen={(detail) => onView({ tab: view.tab, detail })}
      />
    );
  }

  return screen ? <TodayDetail detail={screen} back={`Back to ${title}`} onBack={back} /> : null;
};

const useActivePage = (requestedView: View, onView: (view: View) => void) => {
  const { tabs } = useLayout();
  const home = useFrame('home');
  const cameras = useFrame('cameras');
  const [areas, setAreas] = useState<Record<string, string | undefined>>({});
  const [slide, setSlide] = useState<{ key: string; from: 1 | -1 }>();
  const entities = home?.entities ?? [];
  const { screen, pages, page, cards } = shownPage(tabs, requestedView, areas, entities, cameras);
  const view = screen && screen.id !== requestedView.tab ? tabView(screen.id) : requestedView;
  const area = screen ? areas[screen.id] : undefined;
  const shown = `${view.tab}/${page}/${area ?? ''}`;

  const chipAreas = screen?.areaChips
    ? cardAreas(tabCards(screen), entities, cameras, home?.areas ?? [])
    : [];

  const pick = (next?: string) => {
    if (!screen) return;

    setAreas((current) => ({ ...current, [screen.id]: next }));
    onView(tabView(screen.id));
  };

  const swipe = usePageSwipe((direction) => {
    const counts = tabs.map((tab) => shownPages(tab, areas[tab.id], entities, cameras).length);
    const to = swipeTo(counts, { tab: tabs.indexOf(screen ?? tabs[0]), page }, direction);
    const tab = to && tabs[to.tab];

    if (!to || !tab) return;

    setSlide({ key: `${tab.id}/${to.page}/${areas[tab.id] ?? ''}`, from: direction });
    onView(tabView(tab.id, to.page));
  });

  return {
    tabs,
    screen,
    pages,
    page,
    cards,
    view,
    shown,
    slide,
    swipe,
    chips: chipAreas.length ? { areas: chipAreas, area, onArea: pick } : undefined,
  };
};

export const Active = (props: Props) => {
  const { tabs, screen, pages, page, cards, view, shown, slide, swipe, chips } = useActivePage(
    props.view,
    props.onView,
  );

  const quick = useModule(loadQuick, view.quick === true);
  const open = (next: View) => props.onView({ ...next, page });

  return (
    <DashboardShown value={props.shown}>
      <div className="active">
        {fullScreen(view) ? (
          <Detail view={view} title={screen?.title} onView={props.onView} />
        ) : (
          <>
            <Header {...props} view={view} tabs={tabs} page={page} />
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
