import { restoreAfterTest } from '@visor/testing/render.fixture';

/**
 * An `EventSource` for happy-dom, which has none: it reads its stream through `fetch`, so the
 * test's own backend answers it as it answers the page's other requests. A stream that ends or
 * fails closes, as Safari's does, and the page opens it again.
 */
class FetchedSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = FetchedSource.CONNECTING;
  readonly #abort = new AbortController();

  constructor(readonly url: string) {
    super();
    void this.#read();
  }

  close() {
    this.readyState = FetchedSource.CLOSED;
    this.#abort.abort();
  }

  #dispatch(block: string) {
    const data = /^data: ?(.*)$/m.exec(block)?.[1];

    if (data === undefined) return;

    const event = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';

    this.dispatchEvent(new MessageEvent(event, { data }));
  }

  async #read() {
    try {
      const response = await fetch(new URL(this.url, location.href), {
        headers: { accept: 'text/event-stream' },
        signal: this.#abort.signal,
      });

      if (!response.ok || !response.body)
        throw new Error(`The stream answered ${response.status}.`);

      this.readyState = FetchedSource.OPEN;
      this.dispatchEvent(new Event('open'));

      const decoder = new TextDecoder();
      let text = '';

      const reader = response.body.getReader();

      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        text += decoder.decode(read.value, { stream: true });

        for (let end = text.indexOf('\n\n'); end !== -1; end = text.indexOf('\n\n')) {
          this.#dispatch(text.slice(0, end));
          text = text.slice(end + 2);
        }
      }
    } catch (error) {
      if (this.#abort.signal.aborted) return;

      if (!(error instanceof Error)) throw error;
    }

    if (this.readyState === FetchedSource.CLOSED) return;

    this.readyState = FetchedSource.CLOSED;
    this.dispatchEvent(new Event('error'));
  }
}

/** Gives the page `FetchedSource` until the test ends, unless it already has an `EventSource`. */
export const fetchedEventSource = () => {
  const page = globalThis as { EventSource?: unknown };

  if (page.EventSource) return;

  page.EventSource = FetchedSource;
  restoreAfterTest(() => {
    delete page.EventSource;
  });
};
