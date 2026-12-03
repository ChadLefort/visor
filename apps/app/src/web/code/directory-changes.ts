import { CodeChangesSchema } from '@visor/shared/code/code';
import type { CodeChanges } from '@visor/shared/code/code';
import { editorApiPath } from '@visor/shared/code/paths';
import { SSE_EVENTS } from '@visor/shared/streams/transport';

import { keepOpen } from '~/web/data/event-stream';

type Listener = (changes: CodeChanges) => void;

type Watch = {
  listeners: Set<Listener>;
  close?: () => void;
  opened?: boolean;
  linger?: ReturnType<typeof setTimeout>;
  stopWaking: () => void;
};

// oxlint-disable-next-line visor/comments
// Switching files in a directory leaves it for a moment, which shouldn't cost a new connection.
const LINGER_MS = 5000;

const LOOK_AGAIN: CodeChanges = { changed: [], removed: [], rescan: true };

const watches = new Map<string, Watch>();

const parsed = (event: Event) => {
  if (!(event instanceof MessageEvent) || typeof event.data !== 'string') return undefined;

  try {
    const changes = CodeChangesSchema.safeParse(JSON.parse(event.data));

    return changes.success ? changes.data : undefined;
  } catch {
    return undefined;
  }
};

const tell = ({ listeners }: Watch, changes: CodeChanges) => {
  for (const listener of listeners) listener(changes);
};

const openStream = (directory: string, watch: Watch) => {
  if (watch.close || document.hidden) return;

  watch.close = keepOpen(
    `${editorApiPath('changes')}?${new URLSearchParams({ folder: directory })}`,
    [
      [
        SSE_EVENTS.change,
        (event) => {
          const changes = parsed(event);

          if (changes) tell(watch, changes);
        },
      ],
    ],
    {
      onOpen: () => {
        if (watch.opened) tell(watch, LOOK_AGAIN);

        watch.opened = true;
      },
    },
  );
};

const closeStream = (watch: Watch) => {
  watch.close?.();
  watch.close = undefined;
};

const startWatch = (directory: string) => {
  // A hidden page has nothing to show, and a browser only allows so many connections to a server.
  // Coming back looks again, which catches what it wasn't told.
  const wake = () => {
    if (document.hidden) closeStream(watch);
    else openStream(directory, watch);
  };

  const watch: Watch = {
    listeners: new Set(),
    stopWaking: () => document.removeEventListener('visibilitychange', wake),
  };

  document.addEventListener('visibilitychange', wake);
  watches.set(directory, watch);
  openStream(directory, watch);

  return watch;
};

const endWatch = (directory: string, watch: Watch) => {
  closeStream(watch);
  watch.stopWaking();
  watches.delete(directory);
};

export const watchDirectoryChanges = (directory: string, listener: Listener) => {
  const watch = watches.get(directory) ?? startWatch(directory);

  clearTimeout(watch.linger);
  watch.listeners.add(listener);

  return () => {
    watch.listeners.delete(listener);

    if (!watch.listeners.size) {
      watch.linger = setTimeout(() => endWatch(directory, watch), LINGER_MS);
    }
  };
};
