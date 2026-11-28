import { type CodeChanges, CodeChangesSchema } from '@visor/shared/code/code';
import { editorApiPath } from '@visor/shared/code/paths';
import { SSE_EVENTS } from '@visor/shared/transport';

import { keepOpen } from '~/web/data/event-stream';

type Listener = (changes: CodeChanges) => void;

type Watch = {
  listeners: Set<Listener>;
  close?: () => void;
  /** Whether it's been open before, so opening again might mean something was missed. */
  opened?: boolean;
  linger?: ReturnType<typeof setTimeout>;
  stopWaking: () => void;
};

// Switching files in a folder leaves it for a moment, which shouldn't cost a new connection.
const LINGER_MS = 5_000;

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

const openStream = (folder: string, watch: Watch) => {
  if (watch.close || document.hidden) return;

  watch.close = keepOpen(
    `${editorApiPath('changes')}?${new URLSearchParams({ folder })}`,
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

const startWatch = (folder: string) => {
  // A hidden page has nothing to show, and a browser only allows so many connections to a server.
  // Coming back looks again, which catches what it wasn't told.
  const wake = () => {
    if (document.hidden) closeStream(watch);
    else openStream(folder, watch);
  };

  const watch: Watch = {
    listeners: new Set(),
    stopWaking: () => document.removeEventListener('visibilitychange', wake),
  };

  document.addEventListener('visibilitychange', wake);
  watches.set(folder, watch);
  openStream(folder, watch);

  return watch;
};

const endWatch = (folder: string, watch: Watch) => {
  closeStream(watch);
  watch.stopWaking();
  watches.delete(folder);
};

/** Hears what changes on disk in a folder. However many listen, it's one stream to the server. */
export const watchFolderChanges = (folder: string, listener: Listener) => {
  const watch = watches.get(folder) ?? startWatch(folder);

  clearTimeout(watch.linger);
  watch.listeners.add(listener);

  return () => {
    watch.listeners.delete(listener);

    if (!watch.listeners.size) watch.linger = setTimeout(() => endWatch(folder, watch), LINGER_MS);
  };
};
