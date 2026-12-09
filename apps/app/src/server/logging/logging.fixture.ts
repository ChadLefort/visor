import { afterAll, beforeAll, spyOn } from 'bun:test';

import { reset } from '@logtape/logtape';

import { configureLogging } from './logging';

export const captureLogs = () => {
  const lines: string[] = [];
  const level = process.env.VISOR_LOG_LEVEL;

  const write = (...args: unknown[]) => {
    lines.push(args.map(String).join(' '));
  };

  const logAt = async (next: string | undefined) => {
    if (next === undefined) delete process.env.VISOR_LOG_LEVEL;
    else process.env.VISOR_LOG_LEVEL = next;

    // oxlint-disable-next-line visor/comments -- LogTape colors output on a TTY
    // A terminal gets colors; the plain text a log file gets reads the same wherever tests run.
    const terminal = process.stdout.isTTY;

    process.stdout.isTTY = false;

    try {
      await reset();
      configureLogging.clear();
      await configureLogging();
    } finally {
      process.stdout.isTTY = terminal;
    }
  };

  const spies: { mockRestore: () => void }[] = [];

  beforeAll(() => {
    for (const method of ['debug', 'info', 'warn', 'error'] as const) {
      spies.push(spyOn(console, method).mockImplementation(write));
    }
  });

  afterAll(async () => {
    for (const spy of spies.splice(0)) spy.mockRestore();

    await logAt(level);
  });

  return { lines, logAt };
};
