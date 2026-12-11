import { createStore, useStore } from 'zustand';

const AFTER_PRESS_MS = 1000;

const SETTLE_MS = 600;

export const PRESS_LIMIT_MS = 30_000;

type Hold = {
  holder?: string;
  until: number;
  settling: boolean;
};

const hold = createStore<Hold>()(() => ({ until: 0, settling: false }));

let settled: ReturnType<typeof setTimeout> | undefined;

export const isHeld = () => {
  const { holder, until } = hold.getState();

  return holder !== undefined || Date.now() < until;
};

export const holdFor = (id: string) => hold.setState({ holder: id });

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

export const releaseStarts = () => {
  clearTimeout(settled);
  hold.setState({ holder: undefined, until: 0, settling: false });
};

export const useHeldByOther = (id: string) =>
  useStore(hold, (state) => state.holder !== undefined && state.holder !== id);

export const subscribeSettling = (listener: (settling: boolean) => void) => {
  listener(hold.getState().settling);

  return hold.subscribe((state, previous) => {
    if (state.settling !== previous.settling) listener(state.settling);
  });
};
