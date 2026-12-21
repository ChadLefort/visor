import { expect, test, vi } from 'bun:test';

import {
  PANE_HOST_LIMIT,
  PANES_COMMAND_MS,
  PanesResultSchema,
} from '@visor/shared/panes/window-panes';
import type { PanesCommand } from '@visor/shared/panes/window-panes';
import fixtures from '@visor/shared/panes/window-panes.fixtures.json';

import { createPaneHosts } from './hosts';

const MAC = '9b0d7c1e-6a1f-4a55-8f0e-2f6f1f3f9c10';
const OTHER = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';

const parsedLayout = PanesResultSchema.parse({
  id: MAC,
  host: MAC,
  output: fixtures.layouts[0],
}).output;

if ('error' in parsedLayout) throw new Error(parsedLayout.error);

const LAYOUT = parsedLayout;

const windowOf = (hosts: ReturnType<typeof createPaneHosts>, id = MAC, session = 'mac') => {
  const sent: PanesCommand[] = [];
  const waiters: ((command: PanesCommand) => void)[] = [];
  const end = vi.fn();
  let open = true;
  let read = 0;

  const close = hosts.open({
    id,
    session,
    end,
    send: (command) => {
      if (open) {
        sent.push(command);
        waiters.shift()?.(command);
      }

      return open;
    },
  });

  return {
    sent,
    end,
    close,
    next: () => {
      const already = sent[read];

      if (already) {
        read += 1;

        return Promise.resolve(already);
      }

      return new Promise<PanesCommand>((resolve) => {
        waiters.push((command) => {
          read += 1;
          resolve(command);
        });
      });
    },
    drop: () => {
      open = false;
    },
    answer: (output: unknown = LAYOUT, from = session) =>
      hosts.result(from, { id: sent.at(-1)?.id, host: id, output }),
  };
};

test('with no Mac window open nothing is sent', async () => {
  expect(await createPaneHosts().execute({ action: 'list' })).toEqual({ outcome: 'unavailable' });
});

test('a command reaches the window and its answer comes back', async () => {
  const hosts = createPaneHosts();
  const mac = windowOf(hosts);
  const delivery = hosts.execute({ action: 'split', direction: 'down' });

  await mac.next();

  expect(mac.sent).toMatchObject([{ command: { action: 'split', direction: 'down' } }]);

  mac.answer();

  expect(await delivery).toEqual({ outcome: 'answered', output: LAYOUT });
});

test('the window the owner used last gets the command', async () => {
  let now = 1000;
  const hosts = createPaneHosts({ now: () => now });
  const desk = windowOf(hosts, MAC, 'desk');

  now += 1;

  const laptop = windowOf(hosts, OTHER, 'laptop');

  now += 1;
  hosts.active('desk', MAC);

  const delivery = hosts.execute({ action: 'list' });

  await desk.next();

  expect(desk.sent).toHaveLength(1);
  expect(laptop.sent).toHaveLength(0);

  desk.answer(LAYOUT, 'desk');
  await delivery;
});

test('an answer from another session, another Mac or to another command is refused', async () => {
  const hosts = createPaneHosts();
  const mac = windowOf(hosts);
  const delivery = hosts.execute({ action: 'list' });

  await mac.next();

  expect(() => mac.answer(LAYOUT, 'someone-else')).toThrow('not connected');
  expect(() => hosts.result('mac', { id: mac.sent[0]?.id, host: OTHER, output: LAYOUT })).toThrow(
    'not connected',
  );
  expect(() => hosts.result('mac', { id: crypto.randomUUID(), host: MAC, output: LAYOUT })).toThrow(
    'not connected',
  );
  expect(() => mac.answer({ layout: 'made up' })).toThrow('valid panes result');
  expect(() => hosts.active('someone-else', MAC)).toThrow('not connected');

  mac.answer();

  expect((await delivery).outcome).toBe('answered');
  expect(() => mac.answer()).toThrow('not connected');
});

test('a sent command the Mac never answers has an uncertain outcome', async () => {
  vi.useFakeTimers();

  try {
    const hosts = createPaneHosts();
    const mac = windowOf(hosts);
    const delivery = hosts.execute({ action: 'close' });

    await vi.advanceTimersByTimeAsync(PANES_COMMAND_MS);

    expect(mac.sent).toHaveLength(1);
    expect(await delivery).toEqual({ outcome: 'uncertain' });
  } finally {
    vi.useRealTimers();
  }
});

test('a command that could not be written to the stream was never sent', async () => {
  const hosts = createPaneHosts();
  const mac = windowOf(hosts);

  mac.drop();

  expect(await hosts.execute({ action: 'close' })).toEqual({ outcome: 'unavailable' });
});

test('a call aborted before its turn sends nothing, and one aborted after it is uncertain', async () => {
  const hosts = createPaneHosts();
  const mac = windowOf(hosts);
  const early = new AbortController();
  const late = new AbortController();

  early.abort();

  expect(await hosts.execute({ action: 'list' }, early.signal)).toEqual({ outcome: 'unavailable' });
  expect(mac.sent).toHaveLength(0);

  const delivery = hosts.execute({ action: 'close' }, late.signal);

  await mac.next();
  late.abort();

  expect(await delivery).toEqual({ outcome: 'uncertain' });
  expect(() => mac.answer()).toThrow('not connected');
});

test('a window that closes takes its pending command with it and stops being chosen', async () => {
  const hosts = createPaneHosts();
  const mac = windowOf(hosts);
  const delivery = hosts.execute({ action: 'float' });

  await mac.next();
  mac.close();

  expect(await delivery).toEqual({ outcome: 'uncertain' });
  expect(hosts.connected()).toBe(false);
  expect(await hosts.execute({ action: 'list' })).toEqual({ outcome: 'unavailable' });
});

test('a second command waits for the first to end', async () => {
  const hosts = createPaneHosts();
  const mac = windowOf(hosts);
  const first = hosts.execute({ action: 'split' });
  const second = hosts.execute({ action: 'list' });

  await mac.next();

  expect(mac.sent.map(({ command }) => command.action)).toEqual(['split']);

  mac.answer();
  await first;
  await mac.next();

  expect(mac.sent.map(({ command }) => command.action)).toEqual(['split', 'list']);

  mac.answer();

  expect((await second).outcome).toBe('answered');
});

test('a call aborted while it waits its turn ends at once and is never sent', async () => {
  const hosts = createPaneHosts();
  const mac = windowOf(hosts);
  const waiting = new AbortController();
  const first = hosts.execute({ action: 'split' });
  const second = hosts.execute({ action: 'close' }, waiting.signal);

  await mac.next();
  waiting.abort();

  expect(await second).toEqual({ outcome: 'unavailable' });

  mac.answer();
  await first;

  const third = hosts.execute({ action: 'list' });

  await mac.next();
  mac.answer();
  await third;

  expect(mac.sent.map(({ command }) => command.action)).toEqual(['split', 'list']);
});

test('a window whose stream throws does not hold up the commands after it', async () => {
  const hosts = createPaneHosts();

  hosts.open({
    id: MAC,
    session: 'mac',
    end: () => {},
    send: () => {
      throw new Error('The stream is closed.');
    },
  });

  await expect(hosts.execute({ action: 'list' })).rejects.toThrow('The stream is closed.');

  const mac = windowOf(hosts);
  const next = hosts.execute({ action: 'list' });

  await mac.next();
  mac.answer();

  expect((await next).outcome).toBe('answered');
});

test('a Mac that reconnects replaces its old stream, and only its own session may', () => {
  const hosts = createPaneHosts();
  const before = windowOf(hosts);

  expect(hosts.admits(MAC, 'someone-else')).toBe(false);
  expect(hosts.admits(MAC, 'mac')).toBe(true);

  const after = windowOf(hosts);

  expect(before.end).toHaveBeenCalledTimes(1);

  before.close();

  expect(hosts.connected()).toBe(true);

  after.close();

  expect(hosts.connected()).toBe(false);
});

test('there is room for only so many windows', () => {
  const hosts = createPaneHosts();

  for (let count = 0; count < PANE_HOST_LIMIT; count++) windowOf(hosts, crypto.randomUUID());

  expect(hosts.admits(crypto.randomUUID(), 'mac')).toBe(false);
});

test('closing ends every stream and fails what was pending', async () => {
  const hosts = createPaneHosts();
  const mac = windowOf(hosts);
  const delivery = hosts.execute({ action: 'list' });

  await mac.next();
  hosts.close();

  expect(await delivery).toEqual({ outcome: 'uncertain' });
  expect(mac.end).toHaveBeenCalledTimes(1);
});
