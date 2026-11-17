import { createStore, useStore } from 'zustand';

// How long every Start waits after a press settles, past the list redrawing around it.
const AFTER_PRESS_MS = 1_000;

/** How long every Start waits after the rows on screen move, for whatever reason. */
export const SETTLE_MS = 600;

/** How long a press holds the other Starts before it lets them go, even with no answer yet. */
export const PRESS_LIMIT_MS = 30_000;

type Hold = {
  /** The to-do whose Start press is going, which holds every other Start. */
  holder?: string;
  /** Until when, in milliseconds, every Start waits. */
  until: number;
  /** The rows just moved, so presses wait and Starts show no pressed look. */
  settling: boolean;
};

const hold = createStore<Hold>()(() => ({ until: 0, settling: false }));

let settled: ReturnType<typeof setTimeout> | undefined;

/** Whether a press of any Start does nothing now. */
export const isHeld = () => {
  const { holder, until } = hold.getState();

  return holder !== undefined || Date.now() < until;
};

/** A press of this to-do's Start is going; every other Start waits until it lets go. */
export const holdFor = (id: string) => hold.setState({ holder: id });

/** The press let go: the other Starts wait a moment more, then go again. */
export const letGo = (id: string) => {
  if (hold.getState().holder !== id) return;

  hold.setState((state) => ({
    holder: undefined,
    until: Math.max(state.until, Date.now() + AFTER_PRESS_MS),
  }));
};

/**
 * The rows on screen moved: every Start waits `SETTLE_MS` from now, the last move counting, so a
 * row that moved under the pointer can't take a press meant for another.
 */
export const settle = () => {
  clearTimeout(settled);
  hold.setState((state) => ({
    until: Math.max(state.until, Date.now() + SETTLE_MS),
    settling: true,
  }));
  settled = setTimeout(() => hold.setState({ settling: false }), SETTLE_MS);
};

/** Lets every Start go again at once, as leaving the page does. */
export const releaseStarts = () => {
  clearTimeout(settled);
  hold.setState({ holder: undefined, until: 0, settling: false });
};

/** The to-do whose press holds the rest, if one does. */
export const startHolder = () => hold.getState().holder;

/** Whether another to-do's press holds this one's Start, which then shows as waiting. */
export const useHeldByOther = (id: string) =>
  useStore(hold, (state) => state.holder !== undefined && state.holder !== id);

/** Whether the rows just moved, while Starts show no pressed look. */
export const useSettling = () => useStore(hold, (state) => state.settling);
