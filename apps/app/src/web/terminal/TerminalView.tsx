import { TERMINAL_KEYS, terminalVariable } from '@visor/shared/appearance/themes';
import { SSE_EVENTS } from '@visor/shared/transport';
import { call, errorText } from '@visor/ui/api';
import { runShortcut } from '@visor/ui/commands/registry';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';
import { FitAddon, Ghostty, Terminal } from 'ghostty-web';
import wasm from 'ghostty-web/ghostty-vt.wasm?url';
import { RotateCcw } from 'lucide-react';
import { type FC, useEffect, useEffectEvent, useRef, useState } from 'react';

import { useAppearance } from '@/web/themes/apply';

import { type ShellRoutes, shellRoutes } from './api';
import { openWebLinksOnly } from './terminal-links';
import { TERMINAL_RESET } from './terminal-reset';

// An installed Nerd Font draws prompt icons and powerline glyphs; the bundled font covers the rest.
const FONT_FAMILY =
  '"JetBrainsMono Nerd Font", "JetBrainsMono NF", "Symbols Nerd Font Mono", "JetBrains Mono", "Nerd Glyphs", ui-monospace, monospace';

// The theme's terminal colors, read as the terminal opens: it draws real colors, not variables.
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
  /** The shell couldn't be followed: it ended right away, or the connection went for good. */
  lost: () => void;
  failed: (error: unknown) => void;
  opened: (folder: string) => void;
  /** Beside a file a run opens it without taking the keys from there. */
  takeFocus: () => boolean;
};

const createTerminal = (ghostty: Ghostty, element: HTMLElement) => {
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
  terminal.open(element);
  openWebLinksOnly(terminal);
  // Where Ctrl+J lands in the terminal's pane, not on its header's buttons.
  terminal.textarea?.setAttribute(VIM_ATTRIBUTE.paneFocus, '');
  fit.fit();
  fit.observeResize();

  // App shortcuts still work with the shell focused, without taking its Ctrl keys.
  terminal.attachCustomKeyEventHandler(
    (event) => event.type === 'keydown' && runShortcut(event, true),
  );

  return { terminal, fit };
};

// Sends keystrokes and resizes to the shell; the returned function releases the emulator.
const wireInput = (
  terminal: Terminal,
  fit: FitAddon,
  shell: ShellRoutes,
  failed: TerminalEvents['failed'],
) => {
  let pending = '';
  let sending = false;

  // Keystrokes go out in order, batched while a request is in flight.
  const send = async () => {
    sending = true;

    while (pending) {
      const data = pending;

      pending = '';
      await call(shell.input(data)).catch(failed);
    }

    sending = false;
  };

  const typing = terminal.onData((data) => {
    pending += data;

    if (!sending) void send();
  });

  const resizing = terminal.onResize((size) => {
    void call(shell.resize(size)).catch(() => undefined);
  });

  return () => {
    typing.dispose();
    resizing.dispose();
    fit.dispose();
    terminal.dispose();
  };
};

const streamOutput = (
  terminal: Terminal,
  path: string,
  { ended, lost }: Pick<TerminalEvents, 'ended' | 'lost'>,
) => {
  const source = new EventSource(`${path}/events`);
  const started = performance.now();

  // Each connection starts with the session's recent output, so a reconnect redraws from scratch.
  source.addEventListener('open', () => terminal.write(TERMINAL_RESET));
  source.addEventListener(SSE_EVENTS.data, (event) => terminal.write(JSON.parse(event.data)));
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

// Connects an emulator in `element` to the conversation's shell; the returned function tears it down.
const startTerminal = (
  element: HTMLElement,
  id: string,
  { ended, lost, failed, opened, takeFocus }: TerminalEvents,
) => {
  const path = `/api/terminals/${encodeURIComponent(id)}`;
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

    const { terminal, fit } = createTerminal(ghostty, element);
    const release = wireInput(terminal, fit, shell, failed);

    cleanup = release;

    let folder: string;

    try {
      ({ folder } = await call(shell.open({ cols: terminal.cols, rows: terminal.rows })));
    } catch (failure) {
      failed(failure);

      return;
    }

    if (disposed) return;

    opened(folder);

    const source = streamOutput(terminal, path, { ended, lost });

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
  onFolder: (folder: string) => void;
  onExit: () => void;
};

// Ghostty's emulator in the page, wired to a login shell the backend keeps per conversation.
export const TerminalView: FC<TerminalViewProps> = ({ id, takeFocus = true, onFolder, onExit }) => {
  const host = useRef<HTMLDivElement>(null);
  const [generation, setGeneration] = useState(0);
  const [exited, setExited] = useState(false);
  const [error, setError] = useState<unknown>();
  const ended = useEffectEvent(onExit);
  const wantsFocus = useEffectEvent(() => takeFocus);
  // A terminal can't recolor itself, so a new theme reconnects it, which redraws the running shell.
  const theme = JSON.stringify(useAppearance());

  useEffect(() => {
    const element = host.current;

    if (!element) return;

    return startTerminal(element, id, {
      ended: () => ended(),
      lost: () => setExited(true),
      failed: setError,
      opened: onFolder,
      takeFocus: () => wantsFocus(),
    });
  }, [id, generation, onFolder, theme]);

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
