import type * as z from 'zod/mini';

import { ACTION_MS, discard, FrameRequestError } from './api';

/**
 * A signal that ends with `signal` or after ACTION_MS, whichever comes first. Chrome 106, the
 * frame's WebView, has no `AbortSignal.any`.
 */
const endsWith = (signal: AbortSignal) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACTION_MS);

  const stop = () => {
    clearTimeout(timer);
    controller.abort();
  };

  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });

  const done = () => {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  };

  return { signal: controller.signal, done };
};

export const read = async <T>(
  path: string,
  schema: z.ZodMiniType<T>,
  signal: AbortSignal,
): Promise<T> => {
  const bounded = endsWith(signal);

  try {
    const response = await fetch(path, { signal: bounded.signal });

    if (!response.ok) {
      discard(response);
      throw new FrameRequestError(response.status);
    }

    return schema.parse(await response.json());
  } finally {
    bounded.done();
  }
};
