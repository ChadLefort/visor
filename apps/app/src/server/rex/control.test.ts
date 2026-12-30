import { expect, test, vi } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { rexFixture } from './bridge.fixture';
import { AnySchema, openControl } from './control';

// oxlint-disable-next-line visor/comments -- fake timers stop Bun.sleep, which `eventually` polls with, so this waits on setImmediate instead
const heard = async (check: () => boolean) => {
  while (!check()) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
};

test('a call Rex never answers fails in time and closes the control it held', async () => {
  await using rex = await rexFixture({ silent: 'session.list' });
  const control = await openControl(rex.socket);

  vi.useFakeTimers();

  try {
    const failed = control.call('session.list', {}, AnySchema).catch((error: unknown) => error);

    await heard(() => rex.called('session.list').length === 1);
    vi.advanceTimersByTime(60_000);
    expect(await failed).toMatchObject({ code: 'timeout' });
  } finally {
    vi.useRealTimers();
  }

  await eventually(() => rex.controls().open === 0);
});

test('a call after the connection closed fails at once', async () => {
  await using rex = await rexFixture();
  const control = await openControl(rex.socket);

  const closed = new Promise<void>((resolve) => {
    control.listen({ event: () => {}, closed: resolve });
  });

  control.close();
  await closed;

  vi.useFakeTimers();

  try {
    await expect(control.call('session.list', {}, AnySchema)).rejects.toMatchObject({
      code: 'closed',
    });
  } finally {
    vi.useRealTimers();
  }
});
