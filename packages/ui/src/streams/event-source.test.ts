import { afterEach, expect, test } from 'bun:test';

import { MULTIPLEX_STREAM_PATH } from '@visor/shared/streams/multiplex';

import { openEventSource, setEventSourceOpener } from './event-source';

class FakeSource extends EventTarget {
  static opened: string[] = [];

  constructor(readonly url: string) {
    super();
    FakeSource.opened.push(url);
  }

  close() {}
}

const savedEventSource = Reflect.get(globalThis, 'EventSource');
const savedFetch = globalThis.fetch;

afterEach(() => {
  FakeSource.opened = [];
  setEventSourceOpener((path, init) => new EventSource(path, init));

  if (savedEventSource === undefined) Reflect.deleteProperty(globalThis, 'EventSource');
  else Reflect.set(globalThis, 'EventSource', savedEventSource);

  globalThis.fetch = savedFetch;
});

test('default openEventSource multiplexes known stream paths and passes other paths through', async () => {
  setEventSourceOpener(undefined);
  Reflect.set(globalThis, 'EventSource', FakeSource);
  globalThis.fetch = Object.assign(async () => Response.json({ ok: true }), {
    preconnect: () => {},
  });

  const muxed = openEventSource('/api/events');
  const direct = openEventSource('/custom/stream');

  expect(FakeSource.opened).toEqual([MULTIPLEX_STREAM_PATH, '/custom/stream']);

  muxed.close();
  direct.close();

  for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
});
