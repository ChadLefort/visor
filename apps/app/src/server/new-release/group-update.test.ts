import { expect, test } from 'bun:test';

import type { BackendStatus, LinkView, OwnUpdate } from '@visor/shared/link/link';
import { eventually } from '@visor/testing/eventually.fixture';

import { createGroupUpdate, offeredUpdate } from './group-update';

const HOME = 'https://home.example.com';
const TOWER = 'https://tower.example.com';
const STUDIO = 'https://studio.example.com';

type Machine = {
  build: string;
  bootId?: string;
  update: OwnUpdate;
  onUpdate?: (machine: Machine) => void;
  away?: boolean;
};

const linkOf = (names: Record<string, string>): LinkView => ({
  linked: true,
  self: HOME,
  master: TOWER,
  members: Object.entries(names).map(([url, name]) => ({ url, name })),
  sync: { todos: false, calendar: false },
});

const NAMES: Record<string, string> = { [HOME]: 'Home', [TOWER]: 'Tower', [STUDIO]: 'Studio' };
const READY = { build: '0.1.0 (abc123def)', update: { state: 'ready' } } as const;
const CURRENT = { ...READY, build: '0.2.0 (def456abc)' };

const becomes = (version: string) => (machine: Machine) => {
  machine.build = `${version} (def456abc)`;
};

const idle = {
  status: (): OwnUpdate => ({ state: 'ready' }),
  update: async () => {},
  leads: () => false,
  lead: () => {},
};

const group = (machines: Record<string, Machine>, view = linkOf(NAMES)) => {
  const events: string[] = [];
  const home: { update: OwnUpdate; error?: string } = { update: { state: 'ready' } };
  const pauses: (() => void)[] = [];
  const github: { latest: string; heard?: string } = { latest: '0.2.0' };
  let paused = Promise.withResolvers<void>();

  const status = async (url: string): Promise<BackendStatus> => {
    const machine = machines[url];

    if (!machine || machine.away) throw new Error('No answer.');

    return { bootId: url, available: true, restarting: false, ...machine };
  };

  const updates = createGroupUpdate({
    own: {
      ...idle,
      status: () => home.update,
      update: async () => {
        events.push('Home');
      },
    },
    restart: {
      status: () => ({ bootId: HOME, available: true, restarting: false, error: home.error }),
    },
    build: '0.1.0 (abc123def)',
    link: {
      view: () => view,
      peerStatus: status,
      updateBackend: async (url) => {
        const machine = machines[url];

        events.push(NAMES[url] ?? url);

        if (machine) machine.onUpdate?.(machine);

        return status(url).catch(() => ({
          bootId: url,
          available: true,
          restarting: true,
          update: { state: 'updating' as const },
        }));
      },
    },
    latest: () => github.heard,
    findLatest: async () => {
      github.heard = github.latest;

      return github.heard;
    },
    pause: () =>
      new Promise((resolve) => {
        pauses.push(resolve);
        paused.resolve();
      }),
  });

  const tick = async () => {
    await paused.promise;
    paused = Promise.withResolvers();
    pauses.splice(0).forEach((resume) => resume());
  };

  const notes = async () =>
    Object.fromEntries((await updates.view()).machines.map(({ url, note }) => [NAMES[url], note]));

  return { updates, events, home, github, tick, notes };
};

const summaryOf = async (states: Record<string, Machine>) =>
  (
    await createGroupUpdate({
      own: idle,
      restart: undefined,
      build: '0.2.0 (def456abc)',
      link: {
        view: () => linkOf(NAMES),
        peerStatus: async (url) => ({
          bootId: url,
          available: true,
          restarting: false,
          ...(states[url] ?? CURRENT),
        }),
        updateBackend: async () => {
          throw new Error('Nobody asked for an update.');
        },
      },
      latest: () => '0.2.0',
      findLatest: async () => '0.2.0',
    }).view()
  ).summary;

test('a Visor that just came back from its own update says how the run ended', async () => {
  expect(await summaryOf({})).toEqual({
    complete: true,
    title: 'Update successful',
    detail: 'Every instance is on the latest version.',
  });

  expect(await summaryOf({ [STUDIO]: READY })).toEqual({
    complete: false,
    title: 'Update finished',
    detail: 'Studio isn’t on the latest version yet.',
  });

  expect((await summaryOf({ [STUDIO]: { ...READY, build: 'abc123def-dirty' } })).complete).toBe(
    true,
  );
});

test('nothing counts as the latest version until GitHub said which that is', async () => {
  const { updates } = group({ [TOWER]: READY, [STUDIO]: READY });

  expect((await updates.view()).summary.complete).toBe(false);
});

const ended = async (updates: ReturnType<typeof group>['updates']) => {
  await eventually(async () => !(await updates.view()).running, { interval: 1 });
};

test('a Visor on its own says why it did not update', async () => {
  const { updates, home } = group({}, { linked: false });

  home.update = { state: 'ready', error: 'Its installer stopped.' };
  expect((await updates.view()).summary).toEqual({
    complete: false,
    title: 'Update failed',
    detail: 'Visor 0.1.0. Couldn’t update: Its installer stopped.',
  });
});

test('linked machines update one after the other, and this one last', async () => {
  const { updates, events, tick, notes } = group({
    [TOWER]: { ...READY, onUpdate: becomes('0.2.0') },
    [STUDIO]: { ...READY, onUpdate: becomes('0.2.0') },
  });

  updates.start();
  updates.start();
  expect(await notes()).toEqual({ Home: 'Waiting', Tower: 'Getting ready', Studio: 'Waiting' });

  await tick();
  await tick();
  await ended(updates);

  expect(events).toEqual(['Tower', 'Studio', 'Home']);
  expect(await notes()).toMatchObject({
    Tower: 'Visor 0.2.0, the latest',
    Studio: 'Visor 0.2.0, the latest',
  });
});

test('one that fails or has to be updated by hand says so, and the rest go on', async () => {
  const { updates, events, tick, notes } = group({
    [TOWER]: {
      ...READY,
      onUpdate: (machine) => {
        machine.update = { state: 'ready', error: 'No room on the disk.' };
      },
    },
    [STUDIO]: { ...READY, update: { state: 'by-hand', package: 'dnf' } },
  });

  updates.start();
  await tick();
  await ended(updates);

  expect(events).toEqual(['Tower', 'Home']);
  expect((await notes()).Tower).toBe(
    'Visor 0.1.0, 0.2.0 is out. Couldn’t update: No room on the disk.',
  );
  expect((await updates.view()).machines.at(-1)).toEqual({
    url: STUDIO,
    state: 'behind',
    note: 'Visor 0.1.0, 0.2.0 is out. Update it on that computer',
    command: expect.stringMatching(/^sudo dnf install https:\/\/github\.com\/ChadLefort\/visor\//),
  });
});

test('one that starts again as it was says so', async () => {
  const { updates, tick, notes } = group({
    [TOWER]: {
      ...READY,
      onUpdate: (machine) => {
        machine.bootId = 'another start';
      },
    },
  });

  updates.start();
  await tick();
  await ended(updates);

  expect((await notes()).Tower).toStartWith('It started again without the update');
});

test('one that was away says so until it is seen on the latest version', async () => {
  const studio: Machine = { ...READY, away: true };

  const { updates, github, notes } = group({
    [TOWER]: { ...READY, update: { state: 'by-hand' } },
    [STUDIO]: studio,
  });

  updates.start();
  await ended(updates);
  studio.away = false;
  expect((await notes()).Studio).toBe('Not reachable, so it wasn’t updated');

  becomes('0.2.0')(studio);
  expect((await notes()).Studio).toBe('Visor 0.2.0, the latest');

  github.heard = '0.3.0';
  expect((await notes()).Studio).toBe('Visor 0.2.0, 0.3.0 is out');
});

test('each step moves a machine on, also while it is away, and a failure stays where it was', async () => {
  const tower: Machine = { ...READY, onUpdate: () => {} };
  const { updates } = group({ [TOWER]: tower }, linkOf({ [HOME]: 'Home', [TOWER]: 'Tower' }));

  const towerAt = async (update: Partial<OwnUpdate>) => {
    tower.update = { state: 'updating', to: '0.2.0', ...update };

    const at = (await updates.view()).machines[1];

    return [at?.note, at?.progress];
  };

  updates.start();
  expect((await updates.view()).machines[0]).toMatchObject({ state: 'waiting', progress: 0 });
  expect(await towerAt({ step: 'checking' })).toEqual(['Getting ready', 0]);
  expect(await towerAt({ step: 'downloading', percent: 0 })).toEqual(['Downloading 0.2.0, 0%', 5]);
  expect(await towerAt({ step: 'downloading', percent: 50 })).toEqual([
    'Downloading 0.2.0, 50%',
    40,
  ]);
  expect(await towerAt({ step: 'unpacking' })).toEqual(['Unpacking 0.2.0', 75]);
  expect(await towerAt({ step: 'installing' })).toEqual(['Installing 0.2.0', 85]);

  tower.away = true;
  expect(await towerAt({})).toEqual(['Installing 0.2.0', 85]);

  const failed = {
    ...READY,
    update: { state: 'ready', error: 'No room.', step: 'unpacking' },
  } as const;

  const done = group({ [TOWER]: failed, [STUDIO]: CURRENT });

  done.github.heard = '0.2.0';
  expect((await done.updates.view()).machines.slice(1)).toMatchObject([
    { state: 'failed', progress: 75 },
    { state: 'updated', progress: 100 },
  ]);
});

test('one that is updating already is waited for, and one whose answer got lost too', async () => {
  const tower: Machine = { ...READY, update: { state: 'updating' } };

  const { updates, events, tick, notes } = group({
    [TOWER]: tower,
    [STUDIO]: {
      ...READY,
      onUpdate: (machine) => {
        machine.update = { state: 'updating', to: '0.2.0', step: 'downloading', percent: 43 };

        throw new Error('No answer.');
      },
    },
  });

  updates.start();
  await tick();
  expect(events).toEqual([]);

  Object.assign(tower, { update: { state: 'ready' } });
  becomes('0.2.0')(tower);
  await tick();
  await eventually(() => events.includes('Studio'), { interval: 1 });
  expect(await notes()).toMatchObject({ Tower: 'Visor 0.2.0, the latest', Home: 'Waiting' });
  await eventually(async () => (await notes()).Studio === 'Downloading 0.2.0, 43%', {
    interval: 1,
  });
  expect(events).toEqual(['Studio']);
});

test('it runs until this one is replaced, unless this one could not stop', async () => {
  const { updates, events, home } = group({});

  home.update = { state: 'updating', to: '0.2.0' };
  expect((await updates.view()).running).toBe(true);
  updates.start();
  expect(events).toEqual([]);

  home.error = 'Backend could not restart safely.';
  expect((await updates.view()).running).toBe(false);
});

test('one without a package to install, and one that is away, are left alone', async () => {
  const { updates, events, notes } = group({
    [TOWER]: { ...READY, update: { state: 'by-hand' } },
    [STUDIO]: { ...READY, away: true },
  });

  updates.start();
  await ended(updates);

  expect(events).toEqual(['Home']);
  expect(await notes()).toMatchObject({
    Tower: 'Visor 0.1.0, 0.2.0 is out. Download it on that computer',
    Studio: 'Not reachable, so it wasn’t updated',
  });
});

test('a Visor offers to update itself alone, or everything it is linked with', () => {
  const byHand = { ...idle, status: (): OwnUpdate => ({ state: 'by-hand' }) };
  const alone: LinkView = { linked: false };

  expect(offeredUpdate(idle, alone)).toBe('one');
  expect(offeredUpdate(byHand, alone)).toBeUndefined();
  expect(offeredUpdate(undefined, alone)).toBeUndefined();
  expect(offeredUpdate(undefined, linkOf(NAMES))).toBe('all');
});
