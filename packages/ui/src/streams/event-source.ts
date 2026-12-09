import { isMultiplexedStreamPath } from '@visor/shared/streams/multiplex';

import { createStreamMultiplexer } from './stream-multiplexer';

export type StreamSource = {
  readonly url: string;
  readonly readyState: number;
  addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void;
  close(): void;
};

type EventSourceOpener = (path: string, init?: EventSourceInit) => StreamSource;

let shared: ReturnType<typeof createStreamMultiplexer> | undefined;
let customOpener: EventSourceOpener | undefined;

// fallow-ignore-next-line unused-export -- the test preload swaps in per-path EventSources; the opener is private to this module
export const setEventSourceOpener = (opener?: EventSourceOpener) => {
  customOpener = opener;
  shared?.reset();
};

export const openEventSource = (path: string, init?: EventSourceInit): StreamSource => {
  if (customOpener) {
    return customOpener(path, init);
  }

  if (!isMultiplexedStreamPath(path)) {
    return new EventSource(path, init);
  }

  shared ??= createStreamMultiplexer();

  return shared.open(path);
};
