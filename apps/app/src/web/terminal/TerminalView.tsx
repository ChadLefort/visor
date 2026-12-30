import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { call, errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { openEventSource } from '@visor/ui/streams/event-source';
import type { FitAddon, Terminal } from 'ghostty-web';
import { RotateCcw } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useTheme } from '~/web/themes/apply';

import { shellRoutes } from './api';
import type { ShellRoutes } from './api';
import { loadGhostty, openTerminal } from './ghostty';
import { createTerminalInput } from './terminal-input';

// A shell that dies this soon never really started, so it stays on screen to say so rather than
// closing before the owner sees anything.
const QUICK_EXIT_MS = 1500;

type TerminalEvents = {
  ended: () => void;
  lost: (error?: unknown) => void;
  failed: (error: unknown) => void;
  opened: (directory: string) => void;
  takeFocus: () => boolean;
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
    terminal.reset();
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
    const ghostty = await loadGhostty();

    if (disposed) return;

    const { terminal, fit } = openTerminal(ghostty, element, { autoFocus: takeFocus() });

    fit.fit();
    fit.observeResize();

    const { replay, release } = wireInput(terminal, fit, shell, failed);

    cleanup = release;

    let directory: string;

    try {
      ({ folder: directory } = await call(
        shell.open({ cols: terminal.cols, rows: terminal.rows }),
      ));
    } catch (error) {
      lost(error);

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
  onDirectory?: (directory: string) => void;
  onExit: () => void;
  onLost?: () => void;
};

export const TerminalView: FC<TerminalViewProps> = ({
  id,
  takeFocus = true,
  onDirectory,
  onExit,
  onLost,
}) => {
  const host = useRef<HTMLDivElement>(null);
  const [generation, setGeneration] = useState(0);
  const [exited, setExited] = useState(false);
  const [error, setError] = useState<unknown>();
  const ended = useEffectEvent(onExit);
  const opened = useEffectEvent((directory: string) => onDirectory?.(directory));

  const lost = useEffectEvent((reason?: unknown) => {
    setExited(true);
    setError(reason);
    onLost?.();
  });

  const wantsFocus = useEffectEvent(() => takeFocus);
  // A terminal can't recolor itself, so a new theme reconnects it, which redraws the running shell.
  const theme = JSON.stringify(useTheme());

  useEffect(() => {
    const element = host.current;

    if (!element) return;

    return startTerminal(element, id, {
      ended: () => ended(),
      lost: (reason) => lost(reason),
      failed: setError,
      opened: (directory) => opened(directory),
      takeFocus: () => wantsFocus(),
    });
  }, [id, generation, theme]);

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
