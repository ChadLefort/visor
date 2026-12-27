import { errorCode } from '@visor/shared/fs-errors';

const FRAME = /^\s+at |^[\w$.<>]*@/;

const framesOf = (error: unknown) =>
  error instanceof Error ? (error.stack ?? '').split('\n').filter((line) => FRAME.test(line)) : [];

// oxlint-disable-next-line visor/comments -- what the log sink sends to Sentry
// Error reports send an error's message and causes, and one from here could quote a chat's title, a
// project or an agent's log. Only its kind and where in Visor's code it came from go on.
export const withoutDetails = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    const failure = new Error(
      ["Usage couldn't be read", errorCode(error)].filter(Boolean).join(': '),
    );

    if (error instanceof Error) failure.name = error.name;

    failure.stack = [String(failure), ...framesOf(error)].join('\n');

    throw failure;
  }
};
