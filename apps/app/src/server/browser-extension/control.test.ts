import { afterEach, expect, setSystemTime, test, vi } from 'bun:test';

import {
  CONTROL_COMMAND_MS,
  CONTROL_LEASE_MS,
  CONTROL_POLL_MS,
} from '@visor/shared/browser/browser-extension-control';
import { RequestError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';

import { createExtensionControl } from './control';

const origin = 'https://pi.example';
const key = 'conversation';
const pairingId = 'pairing';
const click = { type: 'click', node: 'e1' } as const;
const output = { type: 'text', text: 'clicked' } as const;
const start = 1000;

afterEach(() => {
  vi.useRealTimers();
  setSystemTime();
});

const advance = (ms: number) => {
  setSystemTime(Date.now() + ms);
};

const fixture = async () => {
  let active = true;
  let failure: Error | undefined;

  setSystemTime(start);

  const broker = createExtensionControl();

  const grant = await broker.grant({
    pairingId,
    origin,
    key,
    authorized: async () => {
      if (failure) throw failure;

      return active;
    },
  });

  return {
    broker,
    grant,
    expire: () => advance(CONTROL_LEASE_MS),
    revoke: () => {
      active = false;
    },
    setAway: (value: boolean) => {
      failure = value
        ? new RequestError('unavailable', 'The linked Visor is not answering.')
        : undefined;
    },
    fail: (error: Error) => {
      failure = error;
    },
  };
};

// oxlint-disable-next-line visor/test-sleeps -- execute queues its command behind an async grant check, and nothing shows a queued command without dispatching it.
const queued = () => Bun.sleep(1);

const settled = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

const dispatch = (f: Awaited<ReturnType<typeof fixture>>) =>
  eventually(async () => (await f.broker.poll(pairingId, f.grant.grantId)).command, {
    message: 'No command dispatched',
  });

test('control is denied by default, for a wrong conversation, destination or pairing', async () => {
  const f = await fixture();

  try {
    await expect(f.broker.execute(origin, key, crypto.randomUUID(), click)).rejects.toThrow();
    await expect(f.broker.execute(origin, 'another', f.grant.grantId, click)).rejects.toThrow();
    await expect(
      f.broker.execute('https://other.example', key, f.grant.grantId, click),
    ).rejects.toThrow();
    await expect(f.broker.poll('another', f.grant.grantId)).rejects.toThrow();
    expect(() => f.broker.revoke('another', f.grant.grantId)).toThrow();
    expect(await f.broker.poll(pairingId, f.grant.grantId)).toEqual({
      expiresAt: f.grant.expiresAt,
      command: null,
    });
  } finally {
    f.broker.close();
  }
});

test('a renewal extends the lease and never hands out a queued command', async () => {
  const f = await fixture();

  try {
    const result = f.broker.execute(origin, key, f.grant.grantId, click);

    await queued();
    advance(50);

    const renewed = await f.broker.poll(pairingId, f.grant.grantId, { renew: true });

    expect(renewed).toEqual({ expiresAt: start + 50 + CONTROL_LEASE_MS, command: null });
    expect((await f.broker.poll(pairingId, f.grant.grantId)).command?.action).toEqual(click);
    f.broker.close();
    expect(await result).toEqual({ type: 'error', code: 'uncertain' });
  } finally {
    f.broker.close();
  }
});

test('a held poll gets its command the moment it is sent, and answers empty after the poll time', async () => {
  const f = await fixture();
  const held = new AbortController().signal;

  vi.useFakeTimers();

  try {
    const waiting = f.broker.poll(pairingId, f.grant.grantId, { held });

    await settled();

    const result = f.broker.execute(origin, key, f.grant.grantId, click);
    const { command } = await waiting;

    expect(command?.action).toEqual(click);
    expect(command?.expiresAt).toBe(start + CONTROL_COMMAND_MS);

    if (!command) throw new Error('No command dispatched');

    await f.broker.result(pairingId, { grantId: f.grant.grantId, id: command.id, output });
    expect(await result).toEqual(output);

    const idle = f.broker.poll(pairingId, f.grant.grantId, { held });

    await settled();
    vi.advanceTimersByTime(CONTROL_POLL_MS);
    expect(await idle).toEqual({ expiresAt: Date.now() + CONTROL_LEASE_MS, command: null });
  } finally {
    f.broker.close();
  }
});

test('only the latest held poll takes a command, and a lost caller never does', async () => {
  const f = await fixture();
  const lost = new AbortController();
  const held = new AbortController().signal;

  try {
    const first = f.broker.poll(pairingId, f.grant.grantId, { held: lost.signal });

    await settled();
    lost.abort();
    expect((await first).command).toBeNull();

    const replaced = f.broker.poll(pairingId, f.grant.grantId, { held });

    await settled();

    const latest = f.broker.poll(pairingId, f.grant.grantId, { held });

    expect((await replaced).command).toBeNull();
    await settled();

    const result = f.broker.execute(origin, key, f.grant.grantId, click);

    expect((await latest).command?.action).toEqual(click);
    f.broker.close();
    expect(await result).toEqual({ type: 'error', code: 'uncertain' });
  } finally {
    f.broker.close();
  }
});

test.each(['revoke', 'close'] as const)('a held poll is refused at once on %s', async (change) => {
  const f = await fixture();

  try {
    const waiting = f.broker.poll(pairingId, f.grant.grantId, {
      held: new AbortController().signal,
    });

    await settled();

    if (change === 'revoke') f.broker.revoke(pairingId, f.grant.grantId);
    else f.broker.close();

    await expect(waiting).rejects.toThrow();
  } finally {
    f.broker.close();
  }
});

test('queued command expiry is enforced even before its timer callback runs', async () => {
  const f = await fixture();

  try {
    const result = f.broker.execute(origin, key, f.grant.grantId, click);

    await queued();
    advance(CONTROL_COMMAND_MS);
    expect((await f.broker.poll(pairingId, f.grant.grantId)).command).toBeNull();
    expect(await result).toEqual({ type: 'error', code: 'refused' });
  } finally {
    f.broker.close();
  }
});

test("a command's deadline runs from when it was sent, and a result after it is refused", async () => {
  const f = await fixture();

  try {
    const result = f.broker.execute(origin, key, f.grant.grantId, click);

    await queued();
    advance(CONTROL_COMMAND_MS - 1);

    const command = await dispatch(f);

    expect(command.expiresAt).toBe(start + CONTROL_COMMAND_MS);
    advance(1);
    await expect(
      f.broker.result(pairingId, { grantId: f.grant.grantId, id: command.id, output }),
    ).rejects.toThrow();
    f.broker.close();
    expect(await result).toEqual({ type: 'error', code: 'uncertain' });
  } finally {
    f.broker.close();
  }
});

test('commands dispatch once and results cannot be replayed or cross grants/pairings', async () => {
  const f = await fixture();

  try {
    const result = f.broker.execute(origin, key, f.grant.grantId, click);

    await queued();
    await expect(f.broker.execute(origin, key, f.grant.grantId, click)).rejects.toThrow();

    const command = await dispatch(f);

    expect(command.expiresAt).toBe(start + CONTROL_COMMAND_MS);
    expect((await f.broker.poll(pairingId, f.grant.grantId)).command).toBeNull();
    await expect(f.broker.execute(origin, key, f.grant.grantId, click)).rejects.toThrow();
    await expect(
      f.broker.result('other', { ...command, action: undefined, output }),
    ).rejects.toThrow();
    await expect(
      f.broker.result(pairingId, { grantId: f.grant.grantId, id: crypto.randomUUID(), output }),
    ).rejects.toThrow();

    const response = { grantId: f.grant.grantId, id: command.id, output };

    expect(await f.broker.result(pairingId, response)).toEqual({ acknowledged: true });
    expect(await result).toEqual(output);
    await expect(f.broker.result(pairingId, response)).rejects.toThrow();
  } finally {
    f.broker.close();
  }
});

test.each(['expiry', 'revoke', 'authority', 'close'] as const)(
  'dispatched actions fail uncertain on %s and cannot return stale data',
  async (change) => {
    const f = await fixture();

    try {
      const result = f.broker.execute(origin, key, f.grant.grantId, click);
      const command = await dispatch(f);

      if (change === 'expiry') f.expire();

      if (change === 'revoke') f.broker.revoke(pairingId, f.grant.grantId);

      if (change === 'authority') f.revoke();

      if (change === 'close') f.broker.close();

      await expect(
        f.broker.result(pairingId, { grantId: f.grant.grantId, id: command.id, output }),
      ).rejects.toThrow();
      expect(await result).toEqual({ type: 'error', code: 'uncertain' });
      await expect(f.broker.poll(pairingId, f.grant.grantId)).rejects.toThrow();
    } finally {
      f.broker.close();
    }
  },
);

test('a grant outlives a linked Visor that briefly stops answering, without sending or renewing', async () => {
  const f = await fixture();
  const { grantId } = f.grant;

  try {
    const result = f.broker.execute(origin, key, grantId, click);

    await queued();
    f.setAway(true);
    advance(50);

    const unanswered = { expiresAt: f.grant.expiresAt, command: null };

    expect(await f.broker.poll(pairingId, grantId)).toEqual(unanswered);
    expect(await f.broker.poll(pairingId, grantId, { renew: true })).toEqual(unanswered);
    expect(await f.broker.list(origin, key)).toEqual({ grants: [] });
    await expect(f.broker.execute(origin, key, grantId, click)).rejects.toThrow();

    f.setAway(false);

    const { command, expiresAt } = await f.broker.poll(pairingId, grantId);

    expect(expiresAt).toBe(start + 50 + CONTROL_LEASE_MS);

    if (!command) throw new Error('No command dispatched');

    f.setAway(true);
    expect(await f.broker.result(pairingId, { grantId, id: command.id, output })).toEqual({
      acknowledged: true,
    });
    expect(await result).toEqual({ type: 'error', code: 'uncertain' });

    f.setAway(false);
    expect(await f.broker.list(origin, key)).toEqual({ grants: [{ grantId }] });

    f.setAway(true);
    await expect(f.broker.execute(origin, key, grantId, click)).rejects.toThrow('unavailable');
    advance(CONTROL_LEASE_MS);
    await expect(f.broker.poll(pairingId, grantId)).rejects.toThrow();
    f.setAway(false);
    await expect(f.broker.poll(pairingId, grantId)).rejects.toThrow();
  } finally {
    f.broker.close();
  }
});

test('a check that fails for anything but a linked Visor not answering ends the grant', async () => {
  const f = await fixture();

  try {
    f.fail(new RequestError('invalid-request', 'Choose a currently linked instance.'));
    await expect(f.broker.poll(pairingId, f.grant.grantId)).rejects.toThrow('unavailable');
    f.setAway(false);
    await expect(f.broker.poll(pairingId, f.grant.grantId)).rejects.toThrow('unavailable');
  } finally {
    f.broker.close();
  }
});

test('timeout never redelivers a dispatched mutation and late results fail closed', async () => {
  const f = await fixture();

  // oxlint-disable-next-line visor/comments -- Bun's fake timers also fake Bun.sleep
  // Faked before the command is sent so its timeout runs here. Bun fakes Bun.sleep as well, which
  // eventually() waits with, so this waits a turn with setImmediate instead.
  vi.useFakeTimers();

  try {
    const result = f.broker.execute(origin, key, f.grant.grantId, click);

    await settled();

    const { command } = await f.broker.poll(pairingId, f.grant.grantId);

    if (!command) throw new Error('No command dispatched');

    vi.advanceTimersByTime(CONTROL_COMMAND_MS);
    expect(await result).toEqual({ type: 'error', code: 'uncertain' });
    expect((await f.broker.poll(pairingId, f.grant.grantId)).command).toBeNull();
    await expect(
      f.broker.result(pairingId, { grantId: f.grant.grantId, id: command.id, output }),
    ).rejects.toThrow();
  } finally {
    f.broker.close();
  }
});

test.each([false, true])(
  'cancellation cleans up queued and dispatched commands: %s',
  async (dispatched) => {
    const f = await fixture();
    const abort = new AbortController();

    try {
      const result = f.broker.execute(origin, key, f.grant.grantId, click, abort.signal);

      if (dispatched) await dispatch(f);
      else await queued();

      abort.abort();
      expect(await result).toEqual({ type: 'error', code: dispatched ? 'uncertain' : 'refused' });
      expect((await f.broker.poll(pairingId, f.grant.grantId)).command).toBeNull();
      await expect(
        f.broker.execute(origin, key, f.grant.grantId, click, abort.signal),
      ).rejects.toThrow();
    } finally {
      f.broker.close();
    }
  },
);

test('grant limits fail closed; expired grants cannot renew', async () => {
  const f = await fixture();

  try {
    for (let index = 1; index < 20; index++) {
      await f.broker.grant({ pairingId, origin, key: String(index), authorized: async () => true });
    }

    await expect(
      f.broker.grant({ pairingId, origin, key: 'overflow', authorized: async () => true }),
    ).rejects.toThrow();
    f.expire();
    await expect(f.broker.poll(pairingId, f.grant.grantId)).rejects.toThrow();
    expect(await f.broker.list(origin, key)).toEqual({ grants: [] });
  } finally {
    f.broker.close();
  }
});

test('result bounds and action/output mismatch are rejected without completing the command', async () => {
  const f = await fixture();

  try {
    const result = f.broker.execute(origin, key, f.grant.grantId, { type: 'screenshot' });
    const command = await dispatch(f);
    const identity = { grantId: f.grant.grantId, id: command.id };

    await expect(f.broker.result(pairingId, { ...identity, output })).rejects.toThrow();
    await expect(
      f.broker.result(pairingId, {
        ...identity,
        output: { type: 'text', text: 'x'.repeat(100_001) },
      }),
    ).rejects.toThrow();
    await expect(
      f.broker.result(pairingId, {
        ...identity,
        output: { type: 'image', mimeType: 'image/png', data: 'x'.repeat(2_000_001) },
      }),
    ).rejects.toThrow();
    await f.broker.result(pairingId, { ...identity, output: { type: 'error', code: 'refused' } });
    expect(await result).toEqual({ type: 'error', code: 'refused' });
  } finally {
    f.broker.close();
  }
});

test('a grant, revoke or lapse says which conversation changed, and a renewal stays quiet', async () => {
  const changes: string[] = [];

  setSystemTime(start);
  vi.useFakeTimers();

  const broker = createExtensionControl({
    onChange: (changedOrigin, changed) => changes.push(`${changedOrigin} ${changed}`),
  });

  const authorized = async () => true;

  try {
    const first = await broker.grant({ pairingId, origin, key, authorized });

    await broker.grant({ pairingId, origin, key: 'another', authorized });
    expect(changes).toEqual([`${origin} ${key}`, `${origin} another`]);

    advance(CONTROL_LEASE_MS - 1);
    await broker.poll(pairingId, first.grantId);
    await broker.list(origin, key);
    expect(changes).toHaveLength(2);

    broker.revoke(pairingId, first.grantId);
    expect(changes).toHaveLength(3);
    expect(changes.at(-1)).toBe(`${origin} ${key}`);

    advance(2);
    vi.advanceTimersByTime(1000);
    expect(changes).toHaveLength(4);
    expect(changes.at(-1)).toBe(`${origin} another`);

    broker.close();
    expect(changes).toHaveLength(4);
  } finally {
    broker.close();
  }
});

test('closing control before the extension polls never claims a dispatched action', async () => {
  const f = await fixture();

  try {
    const response = f.broker.execute(origin, key, f.grant.grantId, click);

    setImmediate(() => f.broker.close());
    expect(await response).toEqual({ type: 'error', code: 'refused' });
  } finally {
    f.broker.close();
  }
});
