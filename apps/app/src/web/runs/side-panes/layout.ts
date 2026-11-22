import { SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import type { Ticket } from '@visor/shared/types';
import { isMac } from '@visor/ui/keys/keymap';
import { toast } from '@visor/ui/toast';
import { createContext, type CSSProperties, useContext, useEffect, useState } from 'react';

import { useDesktopBrowser } from '@/web/browser/hooks';
import { useBrowserVisibility } from '@/web/browser/visibility';
import { CONVERSATION_ROOM } from '@/web/dashboard/resize/divider';
import { useDeviceVisibility } from '@/web/devices/state';
import { switchInstance } from '@/web/instances/useInstances';
import { desktopBridge, onAnotherInstance } from '@/web/shared/desktop-bridge';

import {
  fitPaneWidth,
  SIDE_PANE_MIN,
  type SidePaneKind,
  sidePaneRoom,
  type SidePaneVisibility,
  useSidePaneWidth,
} from './state';

/** A shown pane's room: the width it takes, left out for its default share, and the most it can. */
export type PaneSpace = { width?: number; max: number; expanded?: boolean };

type SidePaneLayout = {
  /** The conversation's workspace, whose columns move a pane's native view as they resize. */
  workspace: HTMLElement | null;
  panes: Partial<Record<SidePaneKind, PaneSpace>>;
};

export const SidePaneContext = createContext<SidePaneLayout>({ workspace: null, panes: {} });

export const useSidePaneLayout = () => useContext(SidePaneContext);

// Narrower, the conversation and the details column can't both have their room.
const NARROW = CONVERSATION_ROOM + SIDEBAR_LIMITS.details.min;

/** The conversation's workspace and its width, as it resizes. */
export const useRunSpace = () => {
  const [workspace, setWorkspace] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (!workspace) return;

    const observer = new ResizeObserver(() => setWidth(workspace.clientWidth));

    observer.observe(workspace);

    return () => observer.disconnect();
  }, [workspace]);

  // A plain setter, so React hands it null when the workspace goes and nothing keeps the old one.
  return { observe: setWorkspace, workspace, width, narrow: width > 0 && width < NARROW };
};

// A pane's column: its width, or half of what's left until the owner drags it.
const column = (width?: number) => (width === undefined ? 'minmax(0, 1fr)' : `${width}px`);

const room = (available: number) => Math.max(SIDE_PANE_MIN, sidePaneRoom(available));

type SidePanesOptions = {
  ticketKey: string;
  /** The conversation's browser, which only the desktop app shows. */
  browser?: Ticket['browser'];
  isMobile: boolean;
  /** The conversation's workspace and its width, from `useRunSpace`. */
  workspace: HTMLElement | null;
  width: number;
};

type Arrangement = {
  width: number;
  /** The panes' preferred widths, where they show. */
  browser?: { width?: number; expanded: boolean };
  device?: { width?: number };
};

/** Fits the shown panes into the workspace, and lays out its columns for them. */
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

  // The conversation's column, which the expanded browser takes over, then each pane's.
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

// The pane is this computer's, and another instance's chats reach it only once its Settings allow.
const LEND_PANE: SidePaneVisibility = {
  shown: false,
  label: 'Open browser',
  toggle: () => {
    const home = desktopBridge()?.instances[0];
    const computer = isMac() ? 'this Mac' : 'this computer';

    toast.info(
      `Turn on Let linked instances use ${computer}'s browser pane in ${computer}'s Settings`,
      home && {
        action: {
          label: 'Open Settings',
          onPress: () => void switchInstance(home.url, '/settings/browser', home.name),
        },
      },
    );
  },
};

/** Which of a conversation's side panes show, at what widths, and the workspace's columns. */
export const useSidePanes = ({
  ticketKey,
  browser,
  isMobile,
  workspace,
  width,
}: SidePanesOptions) => {
  const [expanded, setExpanded] = useState(false);
  const { desktop } = useDesktopBrowser();
  const elsewhere = onAnotherInstance();
  // Another instance's page draws only a pane this computer made a partition for.
  const drawn = desktop && (!elsewhere || browser?.partition !== undefined) ? browser : undefined;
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
    /** The toolbar offers the browser in the desktop app, where another instance's page explains it. */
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
