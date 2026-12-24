import { withAbortSignal } from '@earendil-works/chord/context';
import type { Context } from '@earendil-works/chord/context';

export const createNews = () => {
  let next = Promise.withResolvers<void>();

  return {
    next: () => next.promise,
    tell: () => {
      next.resolve();
      next = Promise.withResolvers();
    },
  };
};

export type News = ReturnType<typeof createNews>;

export const waitWhile = async (
  news: Pick<News, 'next'>,
  same: () => Promise<boolean>,
  ms: number,
  context: Context,
) => {
  context.abortSignal?.throwIfAborted();

  const timeout = AbortSignal.timeout(ms);
  const { abortSignal } = withAbortSignal(timeout, context);
  const stopped = Promise.withResolvers<void>();

  abortSignal?.addEventListener('abort', () => stopped.resolve(), { once: true });

  for (;;) {
    const next = news.next();

    if (!(await same())) return true;

    await Promise.race([next, stopped.promise]);
    context.abortSignal?.throwIfAborted();

    if (timeout.aborted) return false;
  }
};
