import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { wakeOnEdit } from './file-editor/setup';
import { whileVisible } from './while-visible';

export type HeldConnection<T> = {
  ready: Promise<T | undefined>;
  release: () => void;
};

type IdleReconnectOptions<M, T> = {
  view: EditorView;
  enabled: () => boolean;
  load: () => Promise<M>;
  hold: (loaded: M, onStop: () => void) => HeldConnection<T>;
  attach: (loaded: M, client: T) => void;
  clear: (loaded: M | undefined, fallback: Extension) => void;
};

type State<M> = {
  gone: boolean;
  parked: boolean;
  loaded: M | undefined;
  release: (() => void) | undefined;
  starting: Promise<void> | undefined;
};

const startConnection = async <M, T>(
  state: State<M>,
  options: IdleReconnectOptions<M, T>,
  wake: () => void,
  stop: () => void,
) => {
  const modules = await options.load();

  state.loaded = modules;

  if (state.gone || state.release || !options.enabled()) return;

  let active = false;

  const held = options.hold(modules, () => {
    state.release = undefined;
    state.parked = active;
    active = false;

    if (!state.gone) options.clear(modules, state.parked ? wakeOnEdit(wake) : []);
  });

  state.release = held.release;

  const client = await held.ready;

  if (!client) {
    if (!state.gone && state.release === held.release) stop();

    return;
  }

  if (state.gone || state.release !== held.release) return;

  active = true;
  options.attach(modules, client);
};

/**
 * Holds an editor-attached server that may stop while idle: parks on `wakeOnEdit` and `focusin`
 * after an active session stops, skips parking when startup never became active, and retries when
 * the document becomes visible again.
 */
export const createIdleReconnect = <M, T>(options: IdleReconnectOptions<M, T>) => {
  const state: State<M> = {
    gone: false,
    parked: false,
    loaded: undefined,
    release: undefined,
    starting: undefined,
  };

  const stop = () => {
    state.release?.();
    state.release = undefined;
    state.parked = false;

    if (!state.gone) options.clear(state.loaded, []);
  };

  const wake = () => {
    if (state.parked && !document.hidden) void reconnect();
  };

  const connect = () => {
    if (state.starting) return state.starting;

    if (state.gone || state.release || !options.enabled()) return Promise.resolve();

    state.parked = false;

    return (state.starting = startConnection(state, options, wake, stop).finally(() => {
      state.starting = undefined;
    }));
  };

  const reconnect = () => (document.hidden ? Promise.resolve() : connect());
  const stopVisible = whileVisible(() => void reconnect());

  options.view.dom.addEventListener('focusin', wake);

  return {
    connect,
    reconnect,
    stop,
    dispose: () => {
      state.gone = true;
      options.view.dom.removeEventListener('focusin', wake);
      stopVisible();
      state.release?.();
    },
  };
};
