import { SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CONVERSATION_ROOM, SIDE_PANE_MIN } from '@visor/shared/layout/desktop-layout';
import {
  createContext,
  use,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';

import { useDesktopBrowser } from '~/web/browser/hooks';
import { drawsHere } from '~/web/browser/views';
import { LEND_PANE, useBrowserVisibility } from '~/web/browser/visibility';
import { useDeviceVisibility } from '~/web/devices/state';
import { PaneContext } from '~/web/panes/window/pane-window';

import { fitPaneWidth, sidePaneRoom, useSidePaneWidth } from './state';
import type { SidePaneKind } from './state';

export type PaneSpace = { width?: number; max: number; expanded?: boolean };

type SidePaneLayout = {
  workspace: HTMLElement | null;
  panes: Partial<Record<SidePaneKind, PaneSpace>>;
};

export const SidePaneContext = createContext<SidePaneLayout>({ workspace: null, panes: {} });

export const useSidePaneLayout = () => useContext(SidePaneContext);

// Narrower, the conversation and the details column can't both have their room.
const NARROW = CONVERSATION_ROOM + SIDEBAR_LIMITS.details.min;

export const useRunSpace = () => {
  const [workspace, setWorkspace] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const held = useRef<HTMLDivElement>(null);
  const tiled = use(PaneContext)?.tiled;

  const observe = (node: HTMLDivElement | null) => {
    held.current = node;
    setWorkspace(node);

    if (node) setWidth(node.clientWidth);
  };

  useEffect(() => {
    if (!workspace) return;

    const observer = new ResizeObserver(() => {
      const next = workspace.clientWidth;

      setWidth((current) => (current === next ? current : next));
    });

    observer.observe(workspace);

    return () => observer.disconnect();
  }, [workspace]);

  // oxlint-disable-next-line visor/comments -- the observer alone would draw the old columns at the new width first
  useLayoutEffect(() => {
    if (held.current) setWidth(held.current.clientWidth);
  }, [tiled]);

  return { observe, workspace, width, narrow: width > 0 && width < NARROW };
};

const column = (width?: number) => (width === undefined ? 'minmax(0, 1fr)' : `${width}px`);

const room = (available: number) => Math.max(SIDE_PANE_MIN, sidePaneRoom(available));

type SidePanesOptions = {
  ticketKey: string;
  browser?: Ticket['browser'];
  isMobile: boolean;
  workspace: HTMLElement | null;
  width: number;
};

type Arrangement = {
  width: number;
  browser?: { width?: number; expanded: boolean };
  device?: { width?: number };
};

const arrange = ({ width, browser, device }: Arrangement) => {
  // The device panel keeps its width first, and the browser takes what's left of its own.
  const deviceWidth = device && fitPaneWidth(device.width, width);
  const beside = deviceWidth ?? 0;
  const browserWidth = browser && fitPaneWidth(browser.width, width, beside);

  const panes: SidePaneLayout['panes'] = {
    ...(browser && {
      browser: { width: browserWidth, max: room(width - beside), expanded: browser.expanded },
    }),
    ...(device && { device: { width: deviceWidth, max: room(width) } }),
  };

  const columns = [
    'minmax(0, 1fr)',
    browser && !browser.expanded && column(browserWidth),
    device && column(deviceWidth),
  ].filter(Boolean);

  if (!browser && !device) return { panes, workspaceProps: {} };

  return {
    panes,
    workspaceProps: {
      'data-side-panes': browser?.expanded ? 'expanded' : 'split',
      style: { gridTemplateColumns: columns.join(' ') } as CSSProperties,
    },
  };
};

export const useSidePanes = ({
  ticketKey,
  browser,
  isMobile,
  workspace,
  width,
}: SidePanesOptions) => {
  const [expanded, setExpanded] = useState(false);
  const { desktop, elsewhere } = useDesktopBrowser();
  const drawn = desktop && drawsHere(browser, elsewhere) ? browser : undefined;
  const browserVisibility = useBrowserVisibility(ticketKey, drawn);
  const deviceToggle = useDeviceVisibility(ticketKey);
  // Phones don't offer it: a phone's screen inside a phone's screen leaves no room for either.
  const deviceVisibility = isMobile ? undefined : deviceToggle;
  const showBrowser = browserVisibility.shown;
  const showDevice = Boolean(deviceVisibility?.shown);
  const browserExpanded = showBrowser && expanded;
  const browserWidth = useSidePaneWidth('browser');
  const deviceWidth = useSidePaneWidth('device');

  const { panes, workspaceProps } = arrange({
    width,
    browser: showBrowser ? { width: browserWidth, expanded: browserExpanded } : undefined,
    device: showDevice ? { width: deviceWidth } : undefined,
  });

  return {
    offersBrowser: desktop || elsewhere,
    browser: drawn,
    browserVisibility: elsewhere && !desktop ? LEND_PANE : browserVisibility,
    deviceVisibility,
    showBrowser,
    showDevice,
    browserExpanded,
    setBrowserExpanded: setExpanded,
    shown: showBrowser || showDevice,
    layout: { workspace, panes },
    workspaceProps,
  };
};
