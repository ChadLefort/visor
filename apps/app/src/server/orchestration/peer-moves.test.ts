import { afterEach, expect, test } from 'bun:test';
import { mkdir, readdir, utimes } from 'node:fs/promises';
import { join } from 'node:path';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import { LINK_RUN_BUNDLE_PATH } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import { gitAt } from '~/server/git/repo.fixture';
import type { Application } from '~/server/runtime/application';
import { BoardDoc, requireItem } from '~/server/workflow/documents';

import type { CloneRepository } from './clone';
import {
  asOwner,
  closePeers,
  context,
  holdCheckouts,
  itemOf,
  LONG_WORK,
  LONG_WORK_DONE,
  MAC,
  openMac,
  openTower,
  peers,
  runGate,
  settle,
  startsSettled,
  TOWER,
} from './peer-runs.fixture';

const checkouts = holdCheckouts();

const opens: (() => void)[] = [];

afterEach(async () => {
  for (const open of opens.splice(0)) open();

  await closePeers();
});

const HERE = [{ title: 'API part', brief: 'Change the API.' }];

const commitOnBranch = async (
  app: Application,
  key: string,
  repository: string,
  branch: string,
) => {
  gitAt(repository, 'checkout', '-q', '-b', branch);
  await Bun.write(join(repository, 'a.txt'), `${branch}\n`);
  gitAt(repository, 'commit', '-q', '-am', `Work on ${branch}`);
  gitAt(repository, 'checkout', '-q', 'main');

  const { id } = await itemOf(app, key);

  await app.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = branch;
    item.workspace = repository;
  }, context);

  return gitAt(repository, 'rev-parse', branch);
};

const waitingRun = async (app: Application) => {
  const [run] = (await app.split.startSplit('PROJ-1'))?.runs ?? [];

  if (!run) throw new Error('No run.');

  await eventually(
    async () => (await app.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );

  return run;
};

test('Mac has the repository, and a directory that is no project is refused', async () => {
  const { folder: directory, tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  expect((await tower.split.runInstances(home)).instances).toEqual([
    {
      url: MAC,
      name: expect.any(String),
      online: true,
      repository: 'has',
      canClone: false,
      run: { status: 'Has the repository', pickable: true },
      todo: { status: 'Has the repository', pickable: true },
    },
  ]);

  await expect(tower.split.runInstances(join(directory, 'elsewhere'))).rejects.toThrow(
    'one of your projects',
  );
}, 30_000);

test('the owner asks which instances can take a run, and moves one, over the API', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);

  await waitingRun(tower);

  const asked = await asOwner(TOWER, `/link/repository?project=${encodeURIComponent(home)}`);

  expect(asked.status).toBe(200);
  expect((await asked.json()).instances[0]).toMatchObject({ url: MAC, repository: 'has' });

  const path = '/tickets/PROJ-1/runs/API%20part/move';

  const extra = await asOwner(TOWER, path, {
    method: 'POST',
    body: JSON.stringify({ instance: MAC, note: 'Not on the wire.' }),
  });

  expect(extra.status).toBe(400);

  const moved = await asOwner(TOWER, path, {
    method: 'POST',
    body: JSON.stringify({ instance: MAC }),
  });

  expect(moved.status).toBe(200);
  expect((await moved.json()).split.runs[0]).toMatchObject({ title: 'API part' });
}, 60_000);

test('a Mac without the repository says so, and whether it may clone it', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const cloneDirectory = join(directory, 'clones');

  await mkdir(cloneDirectory);
  await openMac(undefined, { cloneFolder: cloneDirectory });

  const tower = await openTower(home);

  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    online: true,
    repository: 'missing',
    canClone: true,
  });
}, 30_000);

test('an instance too old to know runs, and one offline, answer unknown', async () => {
  const { tower: home } = await checkouts();

  peers.set(MAC, () => Response.json({ error: 'Unknown linked instance.' }, { status: 403 }));

  const tower = await openTower(home);

  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    online: true,
    repository: 'unknown',
  });
}, 30_000);

test('a run here moves to Mac with its branch, and a new run there carries it on', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);
  const head = await commitOnBranch(tower, run.key, home, 'PROJ-1-api');
  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, () => Response.json({ error: 'Its projects changed.' }, { status: 409 }));
  await expect(tower.split.moveRun('PROJ-1', 'API part', MAC)).rejects.toThrow(
    'Mac turned it away: Its projects changed.',
  );
  peers.set(MAC, serve);

  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  await eventually(async () =>
    (await tower.split.readSplit('PROJ-1'))?.runs.some((each) => each.state === 'moved'),
  );

  const [old, next] = (await tower.split.readSplit('PROJ-1'))?.runs ?? [];

  expect(old).toMatchObject({ state: 'moved', movedTo: { url: MAC } });
  expect(next).toMatchObject({ title: 'API part', instance: { url: MAC } });

  await eventually(async () => (await itemOf(mac, next?.instance?.key ?? '')).item);
  expect(gitAt(there, 'rev-parse', 'PROJ-1-api')).toBe(head);

  expect(next?.instance?.path).toBe(`/work/${next?.instance?.key}`);

  const moved = await mac.conversations.snapshot(next?.instance?.key ?? '');

  expect((await itemOf(mac, next?.instance?.key ?? '')).item?.runOf?.instance?.path).toBe(
    '/work/PROJ-1',
  );

  expect(moved.messages[0]?.text).toContain('Carry on from the branch `PROJ-1-api`');

  expect((await tower.conversations.snapshot('PROJ-1')).ticket.stage).toBe('run');
  expect((await itemOf(tower, run.key)).item?.runOf?.state).toBe('moved');
}, 60_000);

test('a run on Mac moves here, its branch coming home first', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);
  const head = await commitOnBranch(mac, run.instance?.key ?? '', there, 'PROJ-1-api');

  await tower.split.moveRun('PROJ-1', 'API part', TOWER);

  await eventually(async () =>
    (await tower.split.readSplit('PROJ-1'))?.runs.some((each) => each.state === 'moved'),
  );

  const next = (await tower.split.readSplit('PROJ-1'))?.runs[1];

  expect(next?.instance).toBeUndefined();
  expect(gitAt(home, 'rev-parse', 'PROJ-1-api-mac')).toBe(head);
  expect((await settle(tower, next?.key ?? '')).messages[0]?.text).toContain(
    'Carry on from the branch `PROJ-1-api-mac`',
  );
}, 60_000);

test('a run with changes it did not commit stays where it is', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  await commitOnBranch(tower, run.key, home, 'PROJ-1-api');
  await Bun.write(join(home, 'loose.txt'), 'not committed\n');
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  await eventually(async () =>
    (await tower.split.readSplit('PROJ-1'))?.runs[0]?.note?.includes("didn't commit"),
  );
  expect((await tower.split.readSplit('PROJ-1'))?.runs).toHaveLength(1);
}, 60_000);

test("a run stays where it is while git can't say whether it left changes uncommitted", async () => {
  const { folder: directory, tower: home, mac: there } = await checkouts();
  const workspace = join(directory, 'unreadable');

  await mkdir(workspace);
  await Bun.write(join(workspace, '.git'), 'gitdir: /nowhere\n');
  await openMac(there);

  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);
  const { id } = await itemOf(tower, run.key);

  await tower.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.workspace = workspace;
  }, context);
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  await eventually(async () => (await runsOf(tower))[0]?.note?.includes("didn't commit"));
  expect(await runsOf(tower)).toHaveLength(1);
}, 60_000);

test('a move to an instance that does not answer changes nothing', async () => {
  const { tower: home } = await checkouts();
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  await expect(tower.split.moveRun('PROJ-1', 'API part', MAC)).rejects.toThrow("didn't answer");
  expect((await tower.split.readSplit('PROJ-1'))?.runs).toEqual([
    expect.objectContaining({ key: run.key, state: 'waiting' }),
  ]);
}, 30_000);

test('removing the conversation that split releases its runs on Mac', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);

  await tower.chats.remove('PROJ-1');

  const key = run.instance?.key ?? '';

  expect((await itemOf(mac, key)).item?.runOf).toBeUndefined();
}, 30_000);

test('Mac clones a repository it has not got into its clone directory, then starts the run', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const cloneDirectory = join(directory, 'clones');

  await mkdir(cloneDirectory);

  const clone: CloneRepository = async (_address, target) => {
    gitAt(directory, 'clone', '-q', home, target);
    gitAt(target, 'remote', 'set-url', 'origin', 'git@github.com:acme/site.git');
  };

  const mac = await openMac(undefined, { cloneFolder: cloneDirectory }, { cloneRepository: clone });
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  await eventually(async () => (await itemOf(mac, key)).item);
  expect((await itemOf(mac, key)).item?.sourceRepo).toBe(join(cloneDirectory, 'site'));
  expect(await readdir(cloneDirectory)).toEqual(['site']);
}, 60_000);

test('a run moves to a Mac that clones the repository first, its branch following', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const cloneDirectory = join(directory, 'clones');

  await mkdir(cloneDirectory);

  const clone: CloneRepository = async (_address, target) => {
    gitAt(directory, 'clone', '-q', home, target);
    gitAt(target, 'remote', 'set-url', 'origin', 'git@github.com:acme/site.git');
  };

  const mac = await openMac(undefined, { cloneFolder: cloneDirectory }, { cloneRepository: clone });
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  const head = await commitOnBranch(tower, run.key, home, 'PROJ-1-moving');

  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  const next = await eventually(async () => {
    const runs = (await tower.split.readSplit('PROJ-1'))?.runs ?? [];

    return runs[1]?.instance?.key && (await itemOf(mac, runs[1].instance.key)).item
      ? runs[1]
      : undefined;
  });

  expect(next?.state).not.toBe('failed');
  expect(gitAt(join(cloneDirectory, 'site'), 'rev-parse', 'PROJ-1-moving')).toBe(head);
}, 60_000);

test('removing the conversation while Mac is away still removes it', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  await waitingRun(tower);
  peers.delete(MAC);
  await tower.chats.remove('PROJ-1');
  expect((await itemOf(tower, 'PROJ-1')).id).toBeUndefined();
}, 30_000);

test('a move whose run its instance no longer answers for changes nothing', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  await waitingRun(tower);
  peers.delete(MAC);

  await expect(tower.split.moveRun('PROJ-1', 'API part', TOWER)).rejects.toThrow("didn't answer");

  const [run] = (await tower.split.readSplit('PROJ-1'))?.runs ?? [];

  expect(run?.state).toBe('waiting');
  expect((await tower.split.readSplit('PROJ-1'))?.runs).toHaveLength(1);
}, 30_000);

test('without a clone directory, Mac refuses a run in a repository it has not got', async () => {
  const { tower: home } = await checkouts();

  await openMac(undefined);

  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  expect(run).toMatchObject({ state: 'failed', note: expect.stringContaining('clone directory') });
}, 30_000);

const gate = () => {
  let open = () => {};

  const held = new Promise<void>((resolve) => {
    open = resolve;
  });

  opens.push(open);

  return { held, open };
};

const runsOf = async (app: Application) => (await app.split.readSplit('PROJ-1'))?.runs ?? [];

test('a run moved while working moves only once it has handled the wrap-up', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);
  const turns = gate();

  runGate.held = turns.held;
  await tower.conversations.message(run.key, 'Use v2.', 'followUp', 'owner-2', []);
  await eventually(
    async () => (await tower.conversations.snapshot(run.key)).ticket.status === 'running',
  );
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  expect(await runsOf(tower)).toHaveLength(1);

  delete runGate.held;
  turns.open();
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');

  const { messages } = await tower.conversations.snapshot(run.key);

  const asked = messages.findLastIndex(
    (message) => message.role === 'user' && /^Move: [0-9a-f-]{36}$/m.test(message.text),
  );

  expect(asked).toBeGreaterThan(-1);
  expect(messages.slice(asked + 1).at(-1)?.text).toContain('The ticket is complete.');
}, 60_000);

const startLongWork = async (app: Application, key: string) => {
  const turns = gate();

  runGate.held = turns.held;
  await app.conversations.message(key, LONG_WORK, 'followUp', 'owner-long', []);
  await eventually(async () => (await app.conversations.snapshot(key)).ticket.status === 'running');

  return () => {
    delete runGate.held;
    turns.open();
  };
};

const textsIn = async (app: Application, key: string) =>
  (await settle(app, key)).messages.map(({ text }) => text);

test.each(['here', 'on Mac'])(
  'a run %s reads a message in the middle of its tool calls',
  async (where) => {
    const { tower: home, mac: there } = await checkouts();
    const mac = await openMac(there);
    const tower = await openTower(home, where === 'here' ? HERE : undefined);
    const run = await waitingRun(tower);
    const [app, key] = where === 'here' ? [tower, run.key] : [mac, run.instance?.key ?? ''];
    const goOn = await startLongWork(app, key);

    await settle(tower, 'PROJ-1');
    await tower.conversations.message(
      'PROJ-1',
      'Tell API part: Use v3.',
      'followUp',
      'owner-3',
      [],
    );
    await settle(tower, 'PROJ-1');
    goOn();
    await eventually(async () =>
      (await textsIn(app, key)).some((text) => text.includes('Use v3.')),
    );
    expect(await textsIn(app, key)).not.toContain(LONG_WORK_DONE);
  },
  60_000,
);

test.each(['here', 'on Mac'])(
  'a run %s in the middle of its tool calls moves without finishing them',
  async (where) => {
    const { tower: home, mac: there } = await checkouts();
    const mac = await openMac(there);
    const tower = await openTower(home, where === 'here' ? HERE : undefined);
    const run = await waitingRun(tower);
    const [app, key] = where === 'here' ? [tower, run.key] : [mac, run.instance?.key ?? ''];
    const goOn = await startLongWork(app, key);

    await tower.split.moveRun('PROJ-1', 'API part', where === 'here' ? MAC : TOWER);
    goOn();
    await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');
    expect(await textsIn(app, key)).not.toContain(LONG_WORK_DONE);
  },
  60_000,
);

test('a move ends with the reason when Mac no longer has the run', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);
  const turns = gate();

  runGate.held = turns.held;
  await tower.split.moveRun('PROJ-1', 'API part', TOWER);
  await mac.chats.remove(run.instance?.key ?? '');
  await eventually(async () => (await runsOf(tower))[0]?.state === 'failed');
  expect((await runsOf(tower))[0]?.note).toContain("It wasn't moved: That");
  expect(await runsOf(tower)).toHaveLength(1);
}, 60_000);

test('a run already moving refuses a second move', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);

  await waitingRun(tower);

  const turns = gate();

  runGate.held = turns.held;
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await expect(tower.split.moveRun('PROJ-1', 'API part', MAC)).rejects.toThrow(
    'is already moving to',
  );
  delete runGate.held;
  turns.open();
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');
  expect(await runsOf(tower)).toHaveLength(2);
}, 60_000);

test('a branch slow to come keeps the move going rather than losing the run', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);
  const head = await commitOnBranch(tower, run.key, home, 'PROJ-1-api');
  const serve = peers.get(TOWER);
  const bundle = gate();
  let asked = false;

  if (!serve) throw new Error('Tower is not open.');

  peers.set(TOWER, async (request) => {
    if (request.url.endsWith(LINK_RUN_BUNDLE_PATH)) {
      asked = true;
      await bundle.held;
    }

    return serve(request);
  });
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  await eventually(() => asked);
  expect(await runsOf(tower)).toEqual([expect.objectContaining({ key: run.key })]);
  expect((await runsOf(tower))[0]?.state).not.toBe('moved');

  bundle.open();

  const next = await eventually(async () => (await runsOf(tower))[1]);

  expect((await runsOf(tower))[0]?.state).toBe('moved');
  expect((await itemOf(mac, next.instance?.key ?? '')).item).toBeDefined();
  expect(gitAt(there, 'rev-parse', 'PROJ-1-api')).toBe(head);
}, 60_000);

const cloningMac = async (directory: string, home: string) => {
  const cloneDirectory = join(directory, 'clones');
  const cloning = gate();

  await mkdir(cloneDirectory);

  const clone: CloneRepository = async (_address, target) => {
    await cloning.held;
    gitAt(directory, 'clone', '-q', home, target);
    gitAt(target, 'remote', 'set-url', 'origin', 'git@github.com:acme/site.git');
  };

  const mac = await openMac(undefined, { cloneFolder: cloneDirectory }, { cloneRepository: clone });

  const cloned = async () => {
    cloning.open();
    await eventually(async () =>
      JSON.stringify(await mac.projects.readProjects()).includes(join(cloneDirectory, 'site')),
    );
    await eventually(() => startsSettled(mac));
  };

  return { mac, cloned };
};

test('a part stopped while Mac clones for it never starts there', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const { mac, cloned } = await cloningMac(directory, home);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await tower.split.stopRun('PROJ-1', 'API part');
  expect((await runsOf(tower))[0]).toMatchObject({ state: 'stopped' });
  expect((await runsOf(tower))[0]?.note ?? '').not.toContain("didn't stop it");

  await cloned();
  expect((await itemOf(mac, run?.instance?.key ?? '')).item).toBeUndefined();
}, 60_000);

test('a part released while Mac clones for it never starts there', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const { mac, cloned } = await cloningMac(directory, home);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await tower.chats.remove('PROJ-1');
  await cloned();
  expect((await itemOf(mac, run?.instance?.key ?? '')).item).toBeUndefined();
}, 60_000);

test('a part of an automatic run counts as one on Mac too', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const { id } = await itemOf(tower, 'PROJ-1');

  await tower.harness.commit(async (tx) => {
    (await requireItem(tx, id ?? ('' as never))).unattended = true;
  }, context);

  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  expect((await eventually(async () => (await itemOf(mac, key)).item))?.unattended).toBe(true);
}, 30_000);

const breakBundles = (url: string) => {
  const serve = peers.get(url);

  if (!serve) throw new Error(`${url} is not open.`);

  peers.set(url, (request) =>
    request.url.endsWith(LINK_RUN_BUNDLE_PATH)
      ? Response.json({ error: "Git couldn't bundle the run's branch." }, { status: 500 })
      : serve(request),
  );

  return () => peers.set(url, serve);
};

test("a branch that can't come home keeps the run where it is, and a later move can go", async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);

  await commitOnBranch(mac, run.instance?.key ?? '', there, 'PROJ-1-api');

  const logging = getConfig();
  const logged: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void logged.push(record) },
    loggers: [
      { category: ['visor', 'orchestration', 'move'], sinks: ['capture'], lowestLevel: 'debug' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  opens.push(() => {
    if (logging) void configure({ ...logging, reset: true });
  });

  runGate.askOnMove = true;

  const mend = breakBundles(MAC);

  await tower.split.moveRun('PROJ-1', 'API part', TOWER);
  await eventually(async () => (await runsOf(tower))[0]?.note?.startsWith("It wasn't moved"));
  expect(await runsOf(tower)).toHaveLength(1);
  expect((await runsOf(tower))[0]?.state).not.toBe('moved');
  expect(logged.map(({ properties }) => properties)).toEqual([
    { run: run.key, error: expect.any(RequestError) },
  ]);

  mend();
  await tower.split.moveRun('PROJ-1', 'API part', TOWER);
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');
}, 60_000);

test("a new run that can't get going leaves the old one stopped, with why and where its work is", async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  await commitOnBranch(tower, run.key, home, 'PROJ-1-api');
  breakBundles(TOWER);

  const stops = countStops();

  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  const [old] = await eventually(async () => {
    const runs = await runsOf(tower);

    return runs[0]?.state === 'stopped' ? runs : undefined;
  });

  expect(await runsOf(tower)).toHaveLength(1);
  expect(old?.note).toStartWith("It wasn't moved: ");
  expect(old?.note).toContain('Its work is on PROJ-1-api. Write to it to carry on here.');
  expect(stops.count).toBeGreaterThan(0);

  await eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.some(
      (message) => message.run?.key === run.key && message.run.state === 'stopped',
    ),
  );
}, 60_000);

test('a run stopped while its new instance clones never brings its branch there', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const { cloned } = await cloningMac(directory, home);
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  await commitOnBranch(tower, run.key, home, 'PROJ-1-moving');
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  await eventually(async () => (await readdir(join(directory, 'clones'))).includes('site'));
  await tower.split.stopRun('PROJ-1', 'API part');

  const serve = peers.get(TOWER);
  let asked = 0;

  if (!serve) throw new Error('Tower is not open.');

  peers.set(TOWER, (request) => {
    if (request.url.endsWith(LINK_RUN_BUNDLE_PATH)) asked += 1;

    return serve(request);
  });
  await cloned();

  expect(asked).toBe(0);
  expect(() =>
    gitAt(join(directory, 'clones', 'site'), 'rev-parse', '--verify', 'PROJ-1-moving'),
  ).toThrow();
  expect(await runsOf(tower)).toEqual([expect.objectContaining({ state: 'stopped' })]);
}, 60_000);

const actionOf = async (request: Request) => {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined);

  return z.object({ action: z.string() }).safeParse(body).data?.action;
};

test('a message naming a move by its line neither finishes nor holds up a real one', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);
  const key = run.instance?.key ?? '';

  runGate.askOnMove = true;
  await mac.conversations.message(key, 'Note.\nMove: api-part-moved', 'followUp', 'owner-4', []);
  await settle(mac, key);

  const serve = peers.get(MAC);
  const wrapUp = gate();
  let delivered: Promise<unknown> | undefined;
  let looks = 0;

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    const action = await actionOf(request);

    if (action === 'message') {
      delivered = wrapUp.held.then(() => serve(request));

      return Response.json({ key });
    }

    if (action === 'look' && delivered) looks += 1;

    return serve(request);
  });

  await tower.split.moveRun('PROJ-1', 'API part', TOWER);
  await eventually(() => looks >= 2);
  expect(await runsOf(tower)).toEqual([expect.objectContaining({ key: run.key })]);

  wrapUp.open();
  await delivered;
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');
}, 60_000);

test('a run whose instance missed a message is still heard when it hands back', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);
  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    if ((await actionOf(request)) === 'message') throw new TypeError('That instance is offline.');

    return serve(request);
  });

  await expect(tower.split.moveRun('PROJ-1', 'API part', TOWER)).rejects.toThrow("didn't answer");
  await mac.conversations.message(run.instance?.key ?? '', 'Use v2.', 'followUp', 'owner-5', []);
  await eventually(async () => (await runsOf(tower))[0]?.state === 'handed-back');
}, 60_000);

test('a carry that asks for the branch before Tower hears the start answered still gets it', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);
  const head = await commitOnBranch(tower, run.key, home, 'PROJ-1-api');
  const towerServe = peers.get(TOWER);
  const macServe = peers.get(MAC);
  const carried = gate();

  if (!towerServe || !macServe) throw new Error('Tower and Mac are not open.');

  peers.set(TOWER, (request) => {
    if (request.url.endsWith(LINK_RUN_BUNDLE_PATH)) carried.open();

    return towerServe(request);
  });

  peers.set(MAC, async (request) => {
    const start = (await actionOf(request)) === 'start';
    const response = await macServe(request);

    if (start) await carried.held;

    return response;
  });
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');
  expect(gitAt(there, 'rev-parse', 'PROJ-1-api')).toBe(head);
}, 60_000);

test('a start Mac does not answer is asked again rather than given up', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);

  await waitingRun(tower);

  const serve = peers.get(MAC);
  let turnedAway = false;

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    if ((await actionOf(request)) === 'start' && !turnedAway) {
      turnedAway = true;

      return Response.json({ error: 'Busy.' }, { status: 503 });
    }

    return serve(request);
  });
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');
  expect(turnedAway).toBe(true);
  expect(await runsOf(tower)).toHaveLength(2);
}, 60_000);

test('removing the conversation releases a new run still getting ready on Mac', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const { cloned } = await cloningMac(directory, home);
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  await commitOnBranch(tower, run.key, home, 'PROJ-1-moving');
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await eventually(async () => (await readdir(join(directory, 'clones'))).includes('site'));
  await tower.chats.remove('PROJ-1');

  const serve = peers.get(TOWER);
  let asked = 0;

  if (!serve) throw new Error('Tower is not open.');

  peers.set(TOWER, (request) => {
    if (request.url.endsWith(LINK_RUN_BUNDLE_PATH)) asked += 1;

    return serve(request);
  });
  await cloned();

  expect(asked).toBe(0);
  expect(() =>
    gitAt(join(directory, 'clones', 'site'), 'rev-parse', '--verify', 'PROJ-1-moving'),
  ).toThrow();
}, 60_000);

test("a clone that fails on Mac says so plainly, without Mac's own paths", async () => {
  const { folder: directory, tower: home } = await checkouts();
  const cloneDirectory = join(directory, 'clones');

  await mkdir(cloneDirectory);
  await openMac(
    undefined,
    { cloneFolder: cloneDirectory },
    {
      cloneRepository: async () => {
        throw new Error("EACCES: permission denied, mkdir '/Users/someone/secret'");
      },
    },
  );

  const tower = await openTower(home);

  await tower.split.startSplit('PROJ-1');

  const [run] = await eventually(async () => {
    const runs = await runsOf(tower);

    return runs[0]?.state === 'failed' ? runs : undefined;
  });

  expect(run?.note).toBe('Cloning failed: something went wrong on this instance.');
}, 60_000);

test('a part Mac turns away says why, rather than that Mac needs updating', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, [
    { title: 'API part', brief: 'Change the API.', instance: 'Mac', model: 'faux/not-there' },
  ]);

  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  expect(run).toMatchObject({
    state: 'failed',
    note: "faux/not-there isn't available on this instance.",
  });
}, 60_000);

const fixableMac = async (directory: string, home: string) => {
  const cloneDirectory = join(directory, 'clones');
  const state = { fixed: false, tries: 0 };

  await mkdir(cloneDirectory);

  const clone: CloneRepository = async (_address, target) => {
    state.tries += 1;

    if (!state.fixed) throw new RequestError('unavailable', "Git couldn't clone it.");

    gitAt(directory, 'clone', '-q', home, target);
    gitAt(target, 'remote', 'set-url', 'origin', 'git@github.com:acme/site.git');
  };

  const mac = await openMac(undefined, { cloneFolder: cloneDirectory }, { cloneRepository: clone });

  return { mac, state };
};

const failedRun = async (app: Application) => {
  const [run] = await eventually(async () => {
    const runs = await runsOf(app);

    return runs[0]?.state === 'failed' ? runs : undefined;
  });

  return run;
};

test('a part that failed on Mac starts when its ticket is split again after the cause is fixed', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const { mac, state } = await fixableMac(directory, home);
  const tower = await openTower(home);

  await tower.split.startSplit('PROJ-1');
  expect((await failedRun(tower))?.note).toBe("Cloning failed: Git couldn't clone it.");

  state.fixed = true;
  await tower.chats.remove('PROJ-1');
  await tower.jira.createTicket({ key: 'PROJ-1', summary: 'Split it', description: '' });
  await settle(tower, 'PROJ-1');

  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await eventually(async () => (await itemOf(mac, run?.instance?.key ?? '')).item);
  expect(state.tries).toBe(2);
}, 60_000);

test('the same start sent again after it failed says so again, and tries nothing', async () => {
  const { folder: directory, tower: home } = await checkouts();
  const { state } = await fixableMac(directory, home);
  const tower = await openTower(home);
  const serve = peers.get(MAC);
  let lost = false;

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    const start = (await actionOf(request)) === 'start';
    const response = await serve(request);

    if (!start || lost) return response;

    lost = true;

    return Response.json({ error: 'Lost.' }, { status: 503 });
  });
  await tower.split.startSplit('PROJ-1');
  await eventually(() => state.tries === 1);

  state.fixed = true;
  await eventually(async () => {
    await tower.split.startSplit('PROJ-1');

    return (await runsOf(tower))[0]?.state === 'failed';
  });
  expect((await runsOf(tower))[0]?.note).toBe("Cloning failed: Git couldn't clone it.");
  expect(state.tries).toBe(1);
}, 60_000);

const countStops = () => {
  const serve = peers.get(MAC);
  const stops = { count: 0 };

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    if ((await actionOf(request)) === 'stop') stops.count += 1;

    return serve(request);
  });

  return stops;
};

const ticketsOn = async (app: Application) =>
  Object.keys((await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets ?? {});

test('a run stopped while its new run is on the way to Mac never starts there', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home, HERE);

  await waitingRun(tower);

  const serve = peers.get(MAC);
  const onTheWay = gate();
  let held = false;
  let answered = false;

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    if ((await actionOf(request)) !== 'start') return serve(request);

    held = true;
    await onTheWay.held;

    const response = await serve(request);

    answered = true;

    return response;
  });
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await eventually(() => held);
  await tower.split.stopRun('PROJ-1', 'API part');
  onTheWay.open();
  await eventually(() => answered);

  expect(await ticketsOn(mac)).toEqual([]);
  expect(await runsOf(tower)).toEqual([expect.objectContaining({ state: 'stopped' })]);
}, 60_000);

test.each([
  ['never answers', 503, "Mac didn't answer for 10 minutes, so it wasn't moved."],
  [
    'answers without recognizing this instance',
    401,
    "Mac doesn't recognize this instance. Check that both computers' clocks are right and that they're still linked. So it wasn't moved.",
  ],
])(
  'a move Mac %s says it waits, then gives up and stops the new run there',
  async (_how, status, why) => {
    const { tower: home, mac: there } = await checkouts();

    await openMac(there);

    const tower = await openTower(home, HERE, { timings: { moveWaitMs: 1500 } });

    await waitingRun(tower);

    const stops = countStops();
    const serve = peers.get(MAC);

    if (!serve) throw new Error('Mac is not open.');

    peers.set(MAC, async (request) =>
      (await actionOf(request)) === 'start'
        ? Response.json({ error: 'Away.' }, { status })
        : serve(request),
    );
    await tower.split.moveRun('PROJ-1', 'API part', MAC);
    await eventually(
      async () =>
        (await runsOf(tower))[0]?.note ===
        'Waiting for Mac to take it. Stop the run to call the move off.',
    );
    await eventually(async () => (await runsOf(tower))[0]?.note?.startsWith(why));
    expect(await runsOf(tower)).toHaveLength(1);
    expect(stops.count).toBeGreaterThan(0);
  },
  60_000,
);

test('a run on Mac kept from moving still brings its branch home', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);
  const head = await commitOnBranch(mac, run.instance?.key ?? '', there, 'PROJ-1-api');

  await Bun.write(join(there, 'loose.txt'), 'not committed\n');
  await tower.split.moveRun('PROJ-1', 'API part', TOWER);
  await eventually(async () => (await runsOf(tower))[0]?.note?.includes("didn't commit"));

  const [kept] = await eventually(async () => {
    const runs = await runsOf(tower);

    return runs[0]?.state === 'handed-back' ? runs : undefined;
  });

  expect(kept?.branch).toBe('PROJ-1-api-mac');
  expect(gitAt(home, 'rev-parse', 'PROJ-1-api-mac')).toBe(head);
}, 60_000);

test('moving a local run never runs a clean filter configured in its workspace', async () => {
  const { folder: directory, tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);
  const marker = join(directory, 'move-filter-ran');
  const later = new Date(Date.now() + 60_000);

  await Bun.write(join(home, '.gitattributes'), '* filter=a=b\n');
  gitAt(home, 'add', '.gitattributes');
  gitAt(home, 'commit', '-q', '-m', 'Add filter attribute');
  gitAt(home, 'config', 'filter.a=b.clean', `touch '${marker}' && cat`);
  await utimes(join(home, 'a.txt'), later, later);

  const { id } = await itemOf(tower, run.key);

  await tower.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.workspace = home;
  }, context);

  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');

  expect(await Bun.file(marker).exists()).toBe(false);
}, 60_000);
