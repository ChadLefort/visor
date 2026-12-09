import type { Api, FetchFunction, Models } from '@earendil-works/pi-ai';

/**
 * Three minutes without a byte. Providers stream thinking, text and keep-alive pings while they
 * work, so even a long uncached prompt sends something well within it.
 */
const QUIET_MS = 180_000;

// The APIs whose adapters send through a given fetch; Google's refuse one and Bedrock's ignore it.
const FETCH_APIS: ReadonlySet<Api> = new Set([
  'anthropic-messages',
  'openai-responses',
  'openai-completions',
  'openai-codex-responses',
  'azure-openai-responses',
  'mistral-conversations',
  'pi-messages',
]);

// "timed out" is a retryable provider error, so the harness tries the request again.
const stalled = () => new Error('The model stream timed out: nothing arrived for 3 minutes.');

// A body that goes quiet fails instead of waiting forever.
const watchBody = (body: ReadableStream<Uint8Array>, quietMs: number) => {
  const reader = body.getReader();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let timer: ReturnType<typeof setTimeout> | undefined;

      const quiet = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(stalled()), quietMs);
      });

      try {
        const chunk = await Promise.race([reader.read(), quiet]);

        if (chunk.done) {
          controller.close();
        } else {
          controller.enqueue(chunk.value);
        }
      } catch (error) {
        reader.cancel(error).catch(() => {
          // The original stall or read error is already sent to the consumer.
        });
        controller.error(error);
      } finally {
        clearTimeout(timer);
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
};

const stallFetch = (base: FetchFunction, quietMs: number): FetchFunction =>
  Object.assign(
    async (input: Parameters<FetchFunction>[0], init?: RequestInit) => {
      const quiet = new AbortController();
      const timer = setTimeout(() => quiet.abort(stalled()), quietMs);
      const signal = init?.signal ? AbortSignal.any([init.signal, quiet.signal]) : quiet.signal;

      try {
        const response = await base(input, { ...init, signal });

        if (!response.body) {
          return response;
        }

        return new Response(watchBody(response.body, quietMs), {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      } finally {
        clearTimeout(timer);
      }
    },
    { preconnect: base.preconnect },
  );

export const guardStalls = (models: Models, quietMs = QUIET_MS): Models => {
  // One wrapper per fetch: adapters that keep their client while the fetch stays the same, like
  // Anthropic's with workload identity federation, keep it and its token.
  const wrappers = new WeakMap<FetchFunction, FetchFunction>();

  const guarded = (base: FetchFunction = fetch) => {
    const known = wrappers.get(base);

    if (known) {
      return known;
    }

    const wrapper = stallFetch(base, quietMs);

    wrappers.set(base, wrapper);

    return wrapper;
  };

  return new Proxy(models, {
    get: (target, property) =>
      property === 'streamSimple'
        ? (((model, request, options) =>
            target.streamSimple(
              model,
              request,
              FETCH_APIS.has(model.api) ? { ...options, fetch: guarded(options?.fetch) } : options,
            )) satisfies Models['streamSimple'])
        : (Reflect.get(target, property) as unknown),
  });
};
