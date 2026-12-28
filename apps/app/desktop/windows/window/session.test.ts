import { expect, test } from 'bun:test';

import type { Connection, SetupEntry } from '../setup/flow';
import { createSession } from './session';
import type { AppRequests } from './session';

const visorIn = (distro: string) => {
  const ended = Promise.withResolvers<void>();

  const visor = {
    stops: 0,
    fails: false,
    die: ended.resolve,
    askToUpdate: () => {},
    refusals: [] as string[],
  };

  return Object.assign(visor, {
    connection: {
      kind: 'wsl',
      offersNetwork: true,
      visor: {
        distro,
        origin: 'http://127.0.0.1:3141',
        claimSession: async () => ({ claim: 'once' }),
        profile: '',
        ended: ended.promise,
        stop: async () => {
          if (visor.fails) throw new Error('busy');

          visor.stops += 1;
        },
        arch: 'x64',
        onUpdateAsked: (asked) => {
          visor.askToUpdate = asked;
        },
        updateDownloaded: () => {},
        refuseUpdate: async (reason) => {
          visor.refusals.push(reason);
        },
      },
    } satisfies Connection,
  });
};

const settled = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

const running = () => {
  const setups: { entry: SetupEntry; finish: (result: Connection | 'closed') => void }[] = [];
  const windows: AppRequests[] = [];
  const did: string[] = [];
  const downloads: AbortSignal[] = [];

  const state = {
    agrees: true,
    answered: Promise.resolve(),
    tray: '',
    newer: true,
    offline: false,
    blocked: false,
    downloaded: Promise.resolve(),
  };

  const session = createSession({
    openSetup: (entry) => {
      const { promise, resolve } = Promise.withResolvers<Connection | 'closed'>();

      setups.push({ entry, finish: resolve });

      return {
        result: promise,
        reveal: () => did.push('reveal setup'),
        close: () => did.push('close setup'),
      };
    },
    openApp: async (_connection, requests) => {
      windows.push(requests);

      return {
        reveal: () => did.push('reveal'),
        close: () => {
          did.push('close');
          requests.closed();
        },
      };
    },
    confirmStop: async (reason) => {
      did.push(`ask ${reason}`);
      await state.answered;

      return state.agrees;
    },
    reportStopFailure: () => did.push('stop failed'),
    showTray: (shown) => {
      state.tray = shown ? JSON.stringify(shown) : '';
    },
    keepUpdateFailure: (reason) => did.push(`keep: ${reason}`),
    prepareUpdate: async (_visor, signal) => {
      if (state.offline) throw new Error('GitHub didn’t answer.');

      downloads.push(signal);
      await state.downloaded;

      if (!state.newer) return undefined;

      return async () => {
        if (state.blocked) throw new Error('Windows did not start the installer.');

        did.push('install');
      };
    },
    quit: () => did.push('quit'),
  });

  const latest = () => {
    const setup = setups.at(-1);
    const window = windows.at(-1);

    if (!setup || !window) throw new Error('Nothing is open.');

    return { setup, window };
  };

  const opened = async (connection: Connection) => {
    void session.start();
    setups[0]?.finish(connection);
    await settled();
    did.length = 0;
  };

  return { session, setups, did, downloads, state, latest, opened };
};

test('closing the first setup quits', async () => {
  const { session, setups, did } = running();

  void session.start();
  session.reveal();
  setups[0]?.finish('closed');
  await settled();
  expect(did).toEqual(['reveal setup', 'close setup', 'quit']);
});

test('stopping asks when agents work or nobody knows, and a failure keeps Visor open', async () => {
  const { session, did, state, latest, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  state.agrees = false;
  session.choose('stop');
  await settled();
  expect(did.splice(0)).toEqual(['reveal', 'ask stop']);

  latest().window.working(0);
  expect(state.tray).toContain('"working":0');
  ubuntu.fails = true;
  session.choose('stop');
  await settled();
  expect(did.splice(0)).toEqual(['stop failed']);

  ubuntu.fails = false;
  session.choose('stop');
  await settled();
  expect(did).toEqual(['close', 'quit']);
  expect(ubuntu.stops).toBe(1);
  expect(state.tray).toBe('');
});

test('a second Stop while the first one still asks is ignored', async () => {
  const { session, setups, did, state, opened } = running();
  const ubuntu = visorIn('Ubuntu');
  const answered = Promise.withResolvers<void>();

  await opened(ubuntu.connection);
  state.answered = answered.promise;
  session.choose('stop');
  session.choose('stop');
  await settled();
  expect(did.splice(0)).toEqual(['reveal', 'ask stop']);

  ubuntu.die();
  await settled();
  answered.resolve();
  await settled();
  expect(ubuntu.stops).toBe(0);
  expect(setups.at(-1)?.entry.kind).toBe('stopped');
  expect(did).not.toContain('quit');
});

test('restarting stops Visor and starts it again', async () => {
  const { setups, did, latest, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  latest().window.restart(true);
  await settled();
  expect(did).toEqual(['close']);
  expect(ubuntu.stops).toBe(1);
  expect(setups.map(({ entry }) => entry.kind)).toEqual(['start', 'start']);
});

test('quitting from the menu stops the Visor in WSL, and only leaves one elsewhere', async () => {
  const local = running();
  const ubuntu = visorIn('Ubuntu');

  await local.opened(ubuntu.connection);
  local.latest().window.quit();
  await settled();
  expect(local.did).toEqual(['reveal', 'ask stop', 'close', 'quit']);
  expect(ubuntu.stops).toBe(1);

  const elsewhere = running();

  await elsewhere.opened({ kind: 'visor', url: 'https://studio.example' });
  elsewhere.latest().window.quit();
  expect(elsewhere.did).toEqual(['quit']);
});

test('switching leaves the distro in use only once it has stopped', async () => {
  const { session, did, state, latest, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  session.choose('switch');

  const { entry, finish } = latest().setup;

  if (entry.kind !== 'switch') throw new Error('Expected to switch.');

  expect(entry.from.distro()).toBe('Ubuntu');
  state.agrees = false;
  expect(await entry.from.leave()).toBe(false);
  state.agrees = true;
  ubuntu.fails = true;
  await expect(entry.from.leave()).rejects.toThrow('busy');
  expect(entry.from.distro()).toBe('Ubuntu');
  ubuntu.fails = false;
  expect(await entry.from.leave()).toBe(true);
  expect(entry.from.distro()).toBeUndefined();

  finish(visorIn('Debian').connection);
  await settled();
  expect(state.tray).toContain('Debian');
  expect(did).not.toContain('quit');
});

test('connecting to the network stops Visor without a second question', async () => {
  const { did, latest, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  latest().window.connectNetwork();

  const { entry, finish } = latest().setup;

  if (entry.kind !== 'network') throw new Error('Expected to connect to the network.');

  expect(entry.distro).toBe('Ubuntu');
  expect(await entry.from.leave()).toBe(true);
  expect(await entry.from.leave()).toBe(true);
  expect(did).toEqual(['close']);
  expect(ubuntu.stops).toBe(1);

  finish('closed');
  await settled();
  expect(did.at(-1)).toBe('quit');
});

test('closing the switcher goes back to the Visor in use', async () => {
  const { session, did, latest, opened } = running();

  await opened(visorIn('Ubuntu').connection);
  session.choose('switch');
  latest().setup.finish('closed');
  await settled();
  expect(did).toEqual(['close setup', 'reveal']);
});

test('a distro that stops under Visor says so', async () => {
  const { setups, did, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  ubuntu.die();
  await settled();
  expect(setups.at(-1)?.entry).toEqual({ kind: 'stopped', distro: 'Ubuntu' });
  expect(did).toEqual(['close', 'close setup']);
});

test('a distro that stops before its window is there says so too', async () => {
  const { session, setups, did } = running();
  const ubuntu = visorIn('Ubuntu');

  void session.start();
  ubuntu.die();
  setups[0]?.finish(ubuntu.connection);
  await settled();
  expect(setups.at(-1)?.entry).toEqual({ kind: 'stopped', distro: 'Ubuntu' });
  expect(did).toEqual(['close', 'close setup']);
});

test('closing the window on another Visor quits', async () => {
  const { did, latest, opened } = running();

  await opened({ kind: 'visor', url: 'https://studio:3142' });
  latest().window.closed();
  expect(did).toEqual(['quit']);
});

test('an update stops Visor without asking, and quits so it can be replaced', async () => {
  const { did, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  ubuntu.askToUpdate();
  await settled();
  expect(ubuntu.stops).toBe(1);
  expect(did).toEqual(['close', 'install', 'quit']);
});

test('an update that cannot be had, or a Visor that will not stop, changes nothing', async () => {
  const { did, state, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  state.offline = true;
  ubuntu.askToUpdate();
  await settled();

  state.offline = false;
  ubuntu.fails = true;
  ubuntu.askToUpdate();
  await settled();

  expect(ubuntu.refusals).toEqual(['GitHub didn’t answer.', 'busy']);
  expect(did).toEqual([]);
});

test('an installer that never started leaves the old Visor open and says so', async () => {
  const { did, state, setups, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  state.blocked = true;
  ubuntu.askToUpdate();
  await settled();
  expect(did).toEqual(['close', 'keep: Windows did not start the installer.']);
  expect(ubuntu.refusals).toEqual([]);
  expect(setups.at(-1)?.entry).toEqual({ kind: 'start' });
  expect(setups).toHaveLength(2);
});

test('a Visor that was started again can update while the download before it still runs', async () => {
  const { did, state, setups, downloads, latest, opened } = running();
  const ubuntu = visorIn('Ubuntu');
  const stuck = Promise.withResolvers<void>();

  await opened(ubuntu.connection);
  state.downloaded = stuck.promise;
  ubuntu.askToUpdate();
  await settled();

  latest().window.restart(true);
  await settled();

  const again = visorIn('Ubuntu');

  setups.at(-1)?.finish(again.connection);
  await settled();
  did.length = 0;
  again.askToUpdate();
  expect(downloads[0]?.aborted).toBe(true);
  stuck.reject(new Error('aborted'));
  state.downloaded = Promise.resolve();
  await settled();
  await settled();
  expect(did).toEqual(['close', 'install', 'quit']);
  expect([...ubuntu.refusals, ...again.refusals]).toEqual([]);
});

test('an update waits for whoever is choosing another distro', async () => {
  const { session, did, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  session.choose('switch');
  ubuntu.askToUpdate();
  await settled();
  expect(ubuntu.refusals).toEqual([expect.stringContaining('waiting for an answer')]);
  expect(did).toEqual([]);
});

test('asked twice, it updates once, and an open question stops it with a reason', async () => {
  const { did, state, opened, latest } = running();
  const ubuntu = visorIn('Ubuntu');
  const answered = Promise.withResolvers<void>();

  await opened(ubuntu.connection);
  state.answered = answered.promise;
  state.agrees = false;
  latest().window.stop();
  ubuntu.askToUpdate();
  ubuntu.askToUpdate();
  await settled();
  expect(ubuntu.refusals).toEqual([expect.stringContaining('waiting for an answer')]);

  answered.resolve();
  await settled();
  ubuntu.askToUpdate();
  ubuntu.askToUpdate();
  await settled();
  expect(ubuntu.stops).toBe(1);
  expect(did.filter((step) => step === 'install')).toHaveLength(1);
});

test('a backend older than this app is started again from this one', async () => {
  const { did, state, setups, opened } = running();
  const ubuntu = visorIn('Ubuntu');

  await opened(ubuntu.connection);
  state.newer = false;
  ubuntu.askToUpdate();
  await settled();
  expect(did).toEqual(['close']);
  expect(setups.at(-1)?.entry).toEqual({ kind: 'start' });
});
