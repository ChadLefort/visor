import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'runtime', 'application']);

type Close = () => unknown;

const newestFirst = (closers: readonly Close[]) =>
  closers.toReversed().map(async (close) => close());

export const createLifecycle = () => {
  const services: Close[] = [];
  const core: Close[] = [];
  let closing: Promise<void> | undefined;

  const closeAll = async () => {
    for (const result of await Promise.allSettled(newestFirst(services))) {
      if (result.status === 'rejected') {
        logger.warning('Part of Visor did not close: {error}', { error: result.reason });
      }
    }

    await Promise.all(newestFirst(core));
  };

  return {
    closes: (close: Close) => {
      services.push(close);
    },
    closesAfterServices: (close: Close) => {
      core.push(close);
    },
    isClosing: () => closing !== undefined,
    close: () => (closing ??= closeAll()),
  };
};

export type Lifecycle = ReturnType<typeof createLifecycle>;
