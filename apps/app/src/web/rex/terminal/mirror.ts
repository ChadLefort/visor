import { REX_EVENTS, RexSizeEventSchema } from '@visor/shared/rex/rex';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import type { FitAddon, Ghostty, Terminal } from 'ghostty-web';

import { keepOpen } from '~/web/data/event-stream';
import { openTerminal } from '~/web/terminal/ghostty';
import { createTerminalInput } from '~/web/terminal/terminal-input';

import type { rexRoutes } from '../api';

const FIT_WAIT_MS = 150;

const unzipped = async (bytes: Uint8Array<ArrayBuffer>) => {
  const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));

  return new Uint8Array(await new Response(plain).arrayBuffer());
};

const dataOf = (event: Event) =>
  event instanceof MessageEvent && typeof event.data === 'string' ? event.data : '';

type Shown = { terminal: Terminal; fit: FitAddon; input: ReturnType<typeof createTerminalInput> };

type Pane = ReturnType<typeof rexRoutes>;

const createScreen = (
  ghostty: Ghostty,
  element: HTMLElement,
  pane: Pane,
  takeFocus: () => boolean,
) => {
  let shown: Shown | undefined;
  let waiting: ReturnType<typeof setTimeout> | undefined;

  const clear = () => {
    shown?.input.dispose();
    shown?.fit.dispose();
    shown?.terminal.dispose();
    shown = undefined;
  };

  const askSize = () => {
    const size = shown?.fit.proposeDimensions();

    if (size) void call(pane.fit(size)).catch(() => undefined);
  };

  const askSoon = () => {
    clearTimeout(waiting);
    waiting = setTimeout(askSize, FIT_WAIT_MS);
  };

  const watcher = new ResizeObserver(askSoon);

  watcher.observe(element);
  // oxlint-disable-next-line visor/comments -- Rex's own app may have taken the size since
  element.addEventListener('focusin', askSoon);

  return {
    show: (snapshot: Uint8Array) => {
      const held = shown !== undefined && element.contains(document.activeElement);
      const autoFocus = shown ? held : takeFocus();

      clear();

      const { terminal, fit } = openTerminal(ghostty, element, {
        autoFocus,
        ...(snapshot.length ? { snapshot } : {}),
      });

      const input = createTerminalInput(terminal, (data) =>
        call(pane.input(data)).catch((error: unknown) =>
          toast.error("Couldn't type into Rex", { error }),
        ),
      );

      shown = { terminal, fit, input };
      askSize();
    },
    write: (output: Uint8Array) => shown?.input.replay(output),
    resize: (cols: number, rows: number) => shown?.terminal.resize(cols, rows),
    release: () => {
      clearTimeout(waiting);
      watcher.disconnect();
      element.removeEventListener('focusin', askSoon);
      clear();
    },
  };
};

type MirrorEvents = {
  live: () => void;
  dropped: () => void;
  failed: (error: unknown) => void;
  takeFocus: () => boolean;
};

export const createMirror = (
  ghostty: Ghostty,
  element: HTMLElement,
  pane: Pane,
  { live, dropped, failed, takeFocus }: MirrorEvents,
) => {
  const screen = createScreen(ghostty, element, pane, takeFocus);

  // oxlint-disable-next-line visor/comments -- unzipping takes a moment, and the output that comes meanwhile goes on top of the snapshot
  let applied: Promise<void> = Promise.resolve();

  const connect = (muted: boolean) => {
    let over = false;

    const inTurn = (apply: (data: string) => void | Promise<void>) => (event: Event) => {
      applied = applied.then(() => (over ? undefined : apply(dataOf(event)))).catch(failed);
    };

    const snapshot = inTurn(async (data) => {
      const bytes = await unzipped(Uint8Array.fromBase64(data));

      if (!over) {
        screen.show(bytes);
        live();
      }
    });

    const output = inTurn((data) => {
      if (data) screen.write(Uint8Array.fromBase64(data));
    });

    const resize = inTurn((data) => {
      const { cols, rows } = RexSizeEventSchema.parse(JSON.parse(data));

      screen.resize(cols, rows);
    });

    const close = keepOpen(
      pane.events,
      muted
        ? [[REX_EVENTS.snapshot, live]]
        : [
            [REX_EVENTS.snapshot, snapshot],
            [REX_EVENTS.data, output],
            [REX_EVENTS.resize, resize],
          ],
      { onOpen: () => {}, onDrop: dropped },
    );

    return () => {
      over = true;
      close();
    };
  };

  return { connect, release: screen.release };
};
