import { afterEach, expect, test } from 'bun:test';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { LINK_RUN_BUNDLE_PATH } from '@visor/shared/link';
import { eventually } from '@visor/testing/eventually.fixture';

import type { Application } from '@/server/runtime/application';
import { requireItem } from '@/server/workflow/documents';

import type { CloneRepository } from './clone';
import {
  asOwner,
  checkouts,
  closePeers,
  context,
  git,
  itemOf,
  MAC,
  openMac,
  openTower,
  peers,
  runGate,
  settle,
  TOWER,
} from './peer-runs.fixture';

afterEach(closePeers);

const HERE = [{ title: 'API part', brief: 'Change the API.' }];

// Gives a run its branch, with a commit of its own, in the checkout it works in.
const commitOnBranch = async (
  app: Application,
  key: string,
  repository: string,
  branch: string,
) => {
  git(repository, 'checkout', '-q', '-b', branch);
  await Bun.write(join(repository, 'a.txt'), `${branch}\n`);
  git(repository, 'commit', '-q', '-am', `Work on ${branch}`);
  git(repository, 'checkout', '-q', 'main');

  const { id } = await itemOf(app, key);

  await app.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = branch;
    item.workspace = repository;
  }, context);

  return git(repository, 'rev-parse', branch);
};

const waitingRun = async (app: Application) => {
  const [run] = (await app.split.startSplit('PROJ-1'))?.runs ?? [];

  if (!run) throw new Error('No run.');

  await eventually(
    async () => (await app.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );

  return run;
};

test('Mac has the repository, and a folder that is no project is refused', async () => {
  const { folder, tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  expect((await tower.split.runInstances(home)).instances).toEqual([
    { url: MAC, name: expect.any(String), online: true, repository: 'has', canClone: false },
  ]);

  await expect(tower.split.runInstances(join(folder, 'elsewhere'))).rejects.toThrow(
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
  const { folder, tower: home } = await checkouts();
  const cloneFolder = join(folder, 'clones');

  await mkdir(cloneFolder);
  await openMac(undefined, { cloneFolder });

  const tower = await openTower(home);

  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    online: true,
    repository: 'missing',
    canClone: true,
  });
}, 30_000);

test('a Mac without the repository or a clone folder can not take the run', async () => {
  const { tower: home } = await checkouts();

  await openMac(undefined);

  const tower = await openTower(home);

  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    repository: 'missing',
    canClone: false,
  });
}, 30_000);

test('an instance too old to know runs, and one offline, answer unknown', async () => {
  const { tower: home } = await checkouts();
  const tower = await openTower(home);

  peers.set(MAC, () => Response.json({ error: 'Unknown linked instance.' }, { status: 403 }));
  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    online: true,
    repository: 'unknown',
  });
}, 30_000);

test('an offline instance answers offline', async () => {
  const { tower: home } = await checkouts();
  const tower = await openTower(home);

  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    online: false,
    repository: 'unknown',
  });
}, 30_000);

test('a run here moves to Mac with its branch, and a new run there carries it on', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);
  const head = await commitOnBranch(tower, run.key, home, 'PROJ-1-api');

  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  await eventually(async () =>
    (await tower.split.readSplit('PROJ-1'))?.runs.some((each) => each.state === 'moved'),
  );

  const [old, next] = (await tower.split.readSplit('PROJ-1'))?.runs ?? [];

  expect(old).toMatchObject({ state: 'moved', movedTo: { url: MAC } });
  expect(next).toMatchObject({ title: 'API part', instance: { url: MAC } });

  // Mac brings the branch over before it starts the run, after it answered.
  await eventually(async () => (await itemOf(mac, next?.instance?.key ?? '')).item);
  expect(git(there, 'rev-parse', 'PROJ-1-api')).toBe(head);

  expect(next?.instance?.path).toBe(`/development/${next?.instance?.key}`);

  const moved = await mac.conversations.snapshot(next?.instance?.key ?? '');

  expect((await itemOf(mac, next?.instance?.key ?? '')).item?.runOf?.instance?.path).toBe(
    '/development/PROJ-1',
  );

  expect(moved.messages[0]?.text).toContain('Carry on from the branch `PROJ-1-api`');

  // The moved run no longer holds the Run stage: only the one that took it over does.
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
  expect(git(home, 'rev-parse', 'PROJ-1-proj-1-api')).toBe(head);
  expect((await settle(tower, next?.key ?? '')).messages[0]?.text).toContain(
    'Carry on from the branch `PROJ-1-proj-1-api`',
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

test('Mac clones a repository it has not got into its clone folder, then starts the run', async () => {
  const { folder, tower: home } = await checkouts();
  const cloneFolder = join(folder, 'clones');

  await mkdir(cloneFolder);

  // Mac's host is Tower's checkout, cloned with the origin the real one has.
  const clone: CloneRepository = async (_address, target) => {
    git(folder, 'clone', '-q', home, target);
    git(target, 'remote', 'set-url', 'origin', 'git@github.com:acme/site.git');
  };

  const mac = await openMac(undefined, { cloneFolder }, { cloneRepository: clone });
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  await eventually(async () => (await itemOf(mac, key)).item);
  expect((await itemOf(mac, key)).item?.sourceRepo).toBe(join(cloneFolder, 'site'));
  expect(await readdir(cloneFolder)).toEqual(['site']);
}, 60_000);

test('a run moves to a Mac that clones the repository first, its branch following', async () => {
  const { folder, tower: home } = await checkouts();
  const cloneFolder = join(folder, 'clones');

  await mkdir(cloneFolder);

  const clone: CloneRepository = async (_address, target) => {
    git(folder, 'clone', '-q', home, target);
    git(target, 'remote', 'set-url', 'origin', 'git@github.com:acme/site.git');
  };

  const mac = await openMac(undefined, { cloneFolder }, { cloneRepository: clone });
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  // A clone has Tower's branches only as remote ones: the run's comes with the move.
  const head = await commitOnBranch(tower, run.key, home, 'PROJ-1-moving');

  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  const next = await eventually(async () => {
    const runs = (await tower.split.readSplit('PROJ-1'))?.runs ?? [];

    return runs[1]?.instance?.key && (await itemOf(mac, runs[1].instance.key)).item
      ? runs[1]
      : undefined;
  });

  expect(next?.state).not.toBe('failed');
  expect(git(join(cloneFolder, 'site'), 'rev-parse', 'PROJ-1-moving')).toBe(head);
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

  // Mac is away, so the run there can't be asked to wrap up, and the move doesn't begin.
  await expect(tower.split.moveRun('PROJ-1', 'API part', TOWER)).rejects.toThrow("didn't answer");

  const [run] = (await tower.split.readSplit('PROJ-1'))?.runs ?? [];

  expect(run?.state).toBe('waiting');
  expect((await tower.split.readSplit('PROJ-1'))?.runs).toHaveLength(1);
}, 30_000);

test('without a clone folder, Mac refuses a run in a repository it has not got', async () => {
  const { tower: home } = await checkouts();

  await openMac(undefined);

  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  expect(run).toMatchObject({ state: 'failed', note: expect.stringContaining('clone folder') });
}, 30_000);

// A gate a test opens when it is ready.
const gate = () => {
  let open = () => {};

  const held = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { held, open };
};

const runsOf = async (app: Application) => (await app.split.readSplit('PROJ-1'))?.runs ?? [];

test('a run moved while working moves only once it has handled the wrap-up', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);
  const turns = gate();

  // The owner's answer starts a turn that stays under way until the gate opens.
  runGate.held = turns.held;
  await tower.conversations.message(run.key, 'Use v2.', 'followUp', 'owner-2', []);
  await eventually(
    async () => (await tower.conversations.snapshot(run.key)).ticket.status === 'running',
  );
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await Bun.sleep(1000);
  expect(await runsOf(tower)).toHaveLength(1);

  delete runGate.held;
  turns.open();
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');

  const { messages } = await tower.conversations.snapshot(run.key);

  const asked = messages.findLastIndex(
    (message) => message.role === 'user' && message.text.includes('Move: api-part-moved'),
  );

  expect(asked).toBeGreaterThan(-1);
  expect(messages.slice(asked + 1).some((message) => message.role === 'assistant')).toBe(true);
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

  if (!serve) throw new Error('Tower is not open.');

  // Tower holds the branch back, as a large one over a slow link would be.
  peers.set(TOWER, async (request) => {
    if (request.url.endsWith(LINK_RUN_BUNDLE_PATH)) await bundle.held;

    return serve(request);
  });
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  const next = await eventually(async () => (await runsOf(tower))[1]);
  const key = next.instance?.key ?? '';

  expect(next.state).toBe('working');
  expect((await itemOf(mac, key)).item).toBeUndefined();

  bundle.open();
  await eventually(async () => (await itemOf(mac, key)).item);
  expect(git(there, 'rev-parse', 'PROJ-1-api')).toBe(head);
}, 60_000);

// Mac, set to clone into its clone folder, with a clone that waits until the test lets it go.
const cloningMac = async (folder: string, home: string) => {
  const cloneFolder = join(folder, 'clones');
  const cloning = gate();

  await mkdir(cloneFolder);

  const clone: CloneRepository = async (_address, target) => {
    await cloning.held;
    git(folder, 'clone', '-q', home, target);
    git(target, 'remote', 'set-url', 'origin', 'git@github.com:acme/site.git');
  };

  const mac = await openMac(undefined, { cloneFolder }, { cloneRepository: clone });

  // Done once the clone is a project there, with time for a start that must not happen.
  const cloned = async () => {
    cloning.open();
    await eventually(() => Bun.file(join(cloneFolder, 'site', '.git', 'HEAD')).exists());
    await eventually(async () =>
      JSON.stringify(await mac.projects.readProjects()).includes(join(cloneFolder, 'site')),
    );
    await Bun.sleep(1000);
  };

  return { mac, cloned };
};

test('a part stopped while Mac clones for it never starts there', async () => {
  const { folder, tower: home } = await checkouts();
  const { mac, cloned } = await cloningMac(folder, home);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await tower.split.stopRun('PROJ-1', 'API part');
  expect((await runsOf(tower))[0]).toMatchObject({ state: 'stopped' });
  expect((await runsOf(tower))[0]?.note ?? '').not.toContain("didn't stop it");

  await cloned();
  expect((await itemOf(mac, run?.instance?.key ?? '')).item).toBeUndefined();
}, 60_000);

test('a part released while Mac clones for it never starts there', async () => {
  const { folder, tower: home } = await checkouts();
  const { mac, cloned } = await cloningMac(folder, home);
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
