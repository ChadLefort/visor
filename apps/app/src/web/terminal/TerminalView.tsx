import { TERMINAL_KEYS, terminalVariable } from '@visor/shared/appearance/themes';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { call, errorText } from '@visor/ui/api';
import { runShortcut } from '@visor/ui/commands/registry';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { openEventSource } from '@visor/ui/streams/event-source';
import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';
import { FitAddon, Ghostty, Terminal } from 'ghostty-web';
import wasm from 'ghostty-web/ghostty-vt.wasm?url';
import { RotateCcw } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useTheme } from '~/web/themes/apply';

import { shellRoutes } from './api';
import type { ShellRoutes } from './api';
import { createTerminalInput } from './terminal-input';
import { openWebLinksOnly } from './terminal-links';
import { TERMINAL_RESET } from './terminal-reset';

// An installed Nerd Font draws prompt icons and powerline glyphs; the bundled font covers the rest.
const FONT_FAMILY =
  '"JetBrainsMono Nerd Font", "JetBrainsMono NF", "Symbols Nerd Font Mono", "JetBrains Mono", "Nerd Glyphs", ui-monospace, monospace';

const terminalTheme = () => {
  const style = getComputedStyle(document.documentElement);

  return Object.fromEntries(
    TERMINAL_KEYS.map((key) => [key, style.getPropertyValue(terminalVariable(key)).trim()]),
  );
};

// A shell that dies this soon never really started, so it stays on screen to say so rather than
// closing before the owner sees anything.
const QUICK_EXIT_MS = 1500;

type TerminalEvents = {
  ended: () => void;
  lost: () => void;
  failed: (error: unknown) => void;
  opened: (directory: string) => void;
  takeFocus: () => boolean;
};

const createTerminal = (ghostty: Ghostty, element: HTMLElement, takeFocus: boolean) => {
  const terminal = new Terminal({
    ghostty,
    fontSize: 14,
    fontFamily: FONT_FAMILY,
    theme: terminalTheme(),
    cursorBlink: true,
    scrollback: 10_000,
  });

  const fit = new FitAddon();

  terminal.loadAddon(fit);

  // oxlint-disable-next-line visor/comments -- ghostty-web focuses a terminal as it opens
  if (!takeFocus) terminal.focus = () => {};

  terminal.open(element);
  Reflect.deleteProperty(terminal, 'focus');
  openWebLinksOnly(terminal);
  terminal.textarea?.setAttribute(VIM_ATTRIBUTE.paneFocus, '');
  fit.fit();
  fit.observeResize();

  // App shortcuts still work with the shell focused, without taking its Ctrl keys.
  terminal.attachCustomKeyEventHandler(
    (event) => event.type === 'keydown' && runShortcut(event, true),
  );

  return { terminal, fit };
};

const wireInput = (
  terminal: Terminal,
  fit: FitAddon,
  shell: ShellRoutes,
  failed: TerminalEvents['failed'],
) => {
  const input = createTerminalInput(terminal, (data) => call(shell.input(data)).catch(failed));

  const resizing = terminal.onResize((size) => {
    void call(shell.resize(size)).catch(() => undefined);
  });

  const release = () => {
    input.dispose();
    resizing.dispose();
    fit.dispose();
    terminal.dispose();
  };

  return { replay: input.replay, release };
};

const streamOutput = (
  terminal: Terminal,
  events: string,
  {
    replay,
    ended,
    lost,
  }: Pick<TerminalEvents, 'ended' | 'lost'> & { replay: (text: string) => void },
) => {
  const source = openEventSource(events);
  const started = performance.now();
  let replayed = false;

  source.addEventListener('open', () => {
    replayed = false;
    terminal.write(TERMINAL_RESET);
  });
  source.addEventListener(SSE_EVENTS.data, (event) => {
    if (typeof event.data !== 'string') return;

    const chunk: unknown = JSON.parse(event.data);
    const show = replayed ? (text: string) => terminal.write(text) : replay;

    replayed = true;

    // oxlint-disable-next-line visor/comments -- ghostty-web throws on an empty string
    // A new shell's first event is its empty scrollback.
    if (typeof chunk === 'string' && chunk) show(chunk);
  });
  source.addEventListener(SSE_EVENTS.exit, () => {
    source.close();

    if (performance.now() - started < QUICK_EXIT_MS) lost();
    else ended();
  });

  // Closed for good, like after a proxy's 502 while the backend restarted and took its shells along.
  source.addEventListener(SSE_EVENTS.error, () => {
    if (source.readyState === EventSource.CLOSED) lost();
  });

  return source;
};

const startTerminal = (
  element: HTMLElement,
  id: string,
  { ended, lost, failed, opened, takeFocus }: TerminalEvents,
) => {
  const shell = shellRoutes(id);
  let disposed = false;
  let cleanup = () => {};

  void (async () => {
    // The bundled copy is a data: URL, which the CSP refuses; this one is served same-origin.
    const ghostty = await Ghostty.load(wasm);

    // A canvas never fetches a font itself, and the glyphs only load for a character in their range.
    await Promise.all([
      document.fonts.load('14px "JetBrains Mono"'),
      document.fonts.load('14px "Nerd Glyphs"', '\ue0b0'),
    ]);

    if (disposed) return;

    const { terminal, fit } = createTerminal(ghostty, element, takeFocus());
    const { replay, release } = wireInput(terminal, fit, shell, failed);

    cleanup = release;

    let directory: string;

    try {
      ({ folder: directory } = await call(
        shell.open({ cols: terminal.cols, rows: terminal.rows }),
      ));
    } catch (error) {
      failed(error);

      return;
    }

    if (disposed) return;

    opened(directory);

    const source = streamOutput(terminal, shell.events, { replay, ended, lost });

    cleanup = () => {
      source.close();
      release();
    };

    if (takeFocus()) terminal.focus();
  })().catch(failed);

  return () => {
    disposed = true;
    cleanup();
  };
};

type TerminalViewProps = {
  id: string;
  takeFocus?: boolean;
  onDirectory: (directory: string) => void;
  onExit: () => void;
};

export const TerminalView: FC<TerminalViewProps> = ({
  id,
  takeFocus = true,
  onDirectory,
  onExit,
}) => {
  const host = useRef<HTMLDivElement>(null);
  const [generation, setGeneration] = useState(0);
  const [exited, setExited] = useState(false);
  const [error, setError] = useState<unknown>();
  const ended = useEffectEvent(onExit);
  const wantsFocus = useEffectEvent(() => takeFocus);
  // A terminal can't recolor itself, so a new theme reconnects it, which redraws the running shell.
  const theme = JSON.stringify(useTheme());

  useEffect(() => {
    const element = host.current;

    if (!element) return;

    return startTerminal(element, id, {
      ended: () => ended(),
      lost: () => setExited(true),
      failed: setError,
      opened: onDirectory,
      takeFocus: () => wantsFocus(),
    });
  }, [id, generation, onDirectory, theme]);

  const restart = () => {
    setExited(false);
    setError(undefined);
    setGeneration(generation + 1);
  };

  return (
    <div className="terminal-view">
      <div ref={host} className="terminal-host" data-terminal-host />
      {(exited || error !== undefined) && (
        <div className="terminal-ended">
          {error !== undefined ? (
            <ErrorNotice>{errorText(error)}</ErrorNotice>
          ) : (
            <span>The shell exited.</span>
          )}
          <Button className="button button-quiet" onPress={restart}>
            <RotateCcw size={16} aria-hidden="true" />
            New shell
          </Button>
        </div>
      )}
    </div>
  );
};
