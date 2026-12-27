import { mock } from 'bun:test';

import type { Ghostty } from 'ghostty-web';

type KeyHandler = (event: KeyboardEvent) => boolean;

// oxlint-disable-next-line visor/comments -- the real one draws on a canvas, which happy-dom has none of
const fakeTerminal = () => {
  let typed: (data: string) => void = () => {};

  const seen = {
    written: [] as string[],
    sizes: [] as [number, number][],
    disposed: false,
    onKey: (() => true) as KeyHandler,
    type: (data: string) => typed(data),
  };

  const terminal = {
    loadAddon: () => {},
    open: () => {},
    dispose: () => {
      seen.disposed = true;
    },
    attachCustomKeyEventHandler: (handler: KeyHandler) => {
      seen.onKey = handler;
    },
    onResize: () => ({ dispose: () => {} }),
    onData: (listener: (data: string) => void) => {
      typed = listener;

      return { dispose: () => {} };
    },
    resize: (cols: number, rows: number) => seen.sizes.push([cols, rows]),
    // oxlint-disable-next-line visor/comments -- as Ghostty does, it answers a program's question while it reads the output that asks it
    write: (data: string | Uint8Array) => {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data);

      seen.written.push(text);

      if (text.includes('\u001b[c')) typed('\u001b[?62c');
    },
  };

  return { seen, terminal };
};

let latest: ReturnType<typeof fakeTerminal>['seen'] | undefined;

export const lastTerminal = () => latest;

const fakeFit = () => ({
  fit: () => {},
  proposeDimensions: () => ({ cols: 90, rows: 30 }),
  observeResize: () => {},
  dispose: () => {},
});

await mock.module('ghostty-web', () => ({
  Terminal: function Terminal() {
    const { seen, terminal } = fakeTerminal();

    latest = seen;

    return terminal;
  },
  FitAddon: function FitAddon() {
    return fakeFit();
  },
  Ghostty: { load: async () => ({}) },
}));

export const { openTerminal } = await import('./ghostty');

// oxlint-disable-next-line visor/comments -- the fake terminal never reads it
export const ghostty = {} as unknown as Ghostty;
