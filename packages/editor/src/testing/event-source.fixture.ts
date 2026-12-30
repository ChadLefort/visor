import { afterEach, beforeEach } from 'bun:test';

type Listener = (event: { data: string }) => void;

export class FakeEventSource {
  static opened: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, Listener>();
  readonly url: string;
  readonly language: string;

  constructor(url = '') {
    this.url = url;
    this.language = url ? (new URL(url, 'http://fixture').searchParams.get('language') ?? '') : '';
    FakeEventSource.opened.push(this);
  }

  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, listener);
  }

  emit(name: string, value: unknown = '') {
    this.listeners.get(name)?.({ data: JSON.stringify(value) });
  }

  close() {
    this.closed = true;
  }
}

export const fakeStreams = () => {
  const { EventSource: realEventSource, fetch: realFetch } = globalThis;

  beforeEach(() => {
    FakeEventSource.opened = [];
    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
    globalThis.fetch = (async () => Response.json({ ok: true })) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.EventSource = realEventSource;
    globalThis.fetch = realFetch;
  });
};

export const flushMicrotasks = async (turns = 10) => {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
};
