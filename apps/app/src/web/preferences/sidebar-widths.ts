import {
  clampSidebarWidth,
  SIDEBAR_LIMITS,
  type SidebarSide,
  type SidebarWidths,
} from '@visor/shared/appearance/sidebar-widths';
import { useStore } from 'zustand';

import { layout } from './layout';

type SidebarCommit = (side: SidebarSide, width: number, release: () => void) => void;

type PendingWidth = { width: number };

/** The details panel's limits, which the shared schema owns, for the CSS that also keeps room free. */
export const DETAILS_LIMITS = {
  '--run-details-min': `${SIDEBAR_LIMITS.details.min}px`,
  '--run-details-max': `${SIDEBAR_LIMITS.details.max}px`,
};

const commits = new Set<SidebarCommit>();
const pending: Partial<Record<SidebarSide, PendingWidth>> = {};

const widthOf = (side: SidebarSide, width: number | null) =>
  clampSidebarWidth(side, width ?? SIDEBAR_LIMITS[side].default);

const read = (side: SidebarSide) => widthOf(side, layout.getState().sidebarWidths[side]);

const update = (side: SidebarSide, width: number) => {
  const next = clampSidebarWidth(side, width);

  layout.setState(({ sidebarWidths }) => ({
    sidebarWidths: {
      ...sidebarWidths,
      [side]: next === SIDEBAR_LIMITS[side].default ? null : next,
    },
  }));
};

export const commitSidebarWidth = (side: SidebarSide) => {
  const change = pending[side] ?? { width: read(side) };

  pending[side] = change;

  const release = () => {
    if (pending[side] === change) delete pending[side];
  };

  if (commits.size === 0) {
    release();

    return;
  }

  for (const commit of commits) commit(side, change.width, release);
};

export const setSidebarWidth = (side: SidebarSide, width: number, commit = true) => {
  const next = clampSidebarWidth(side, width);

  pending[side] = { width: next };
  update(side, next);

  if (commit) commitSidebarWidth(side);
};

export const syncSidebarWidths = (saved: SidebarWidths) => {
  for (const side of ['navigation', 'details'] as const) {
    // A dashboard refresh must not snap a resize back while its save is still in flight.
    if (pending[side] !== undefined) continue;

    update(side, saved[side]);
  }
};

/** The widths this device was resized to, if it ever was. */
export const cachedSidebarWidths = (): SidebarWidths | undefined => {
  const { navigation, details } = layout.getState().sidebarWidths;

  if (navigation === null && details === null) return undefined;

  return { navigation: read('navigation'), details: read('details') };
};

export const subscribeSidebarCommits = (commit: SidebarCommit) => {
  commits.add(commit);

  return () => {
    commits.delete(commit);
  };
};

export const useSidebarWidth = (side: SidebarSide) =>
  useStore(layout, (state) => widthOf(side, state.sidebarWidths[side]));
