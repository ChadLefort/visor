import { afterEach, expect, test } from 'bun:test';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { LINK_RUN_BUNDLE_PATH } from '@visor/shared/link';
import { WorkflowControlError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';

import type { Application } from '@/server/runtime/application';
import { BoardDoc, requireItem } from '@/server/workflow/documents';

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
  startsSettled,
  TOWER,
} from './peer-runs.fixture';

const opens: (() => void)[] = [];

// Every gate opens when a test ends, so a test that fails never leaves a turn waiting on one.
afterEach(async () => {
  for (const open of opens.splice(0)) open();

  await closePeers();
});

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

  // The owner's answer starts a turn that stays under way until the gate opens.
  runGate.held = turns.held;
  await tower.conversations.message(run.key, 'Use v2.', 'followUp', 'owner-2', []);
  await eventually(
    async () => (await tower.conversations.snapshot(run.key)).ticket.status === 'running',
  );
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  // The wrap-up waits behind the held turn, so nothing can have settled after it yet.
  expect(await runsOf(tower)).toHaveLength(1);

  delete runGate.held;
  turns.open();
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');

  const { messages } = await tower.conversations.snapshot(run.key);

  const asked = messages.findLastIndex(
    (message) => message.role === 'user' && /^Move: [0-9a-f-]{36}$/m.test(message.text),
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
  let asked = false;

  if (!serve) throw new Error('Tower is not open.');

  // Tower holds the branch back, as a large one over a slow link would be.
  peers.set(TOWER, async (request) => {
    if (request.url.endsWith(LINK_RUN_BUNDLE_PATH)) {
      asked = true;
      await bundle.held;
    }

    return serve(request);
  });
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  // Mac answered the start and asked for the branch; until the new run is under way there, the
  // old one is still the part's run.
  await eventually(() => asked);
  expect(await runsOf(tower)).toEqual([expect.objectContaining({ key: run.key })]);
  expect((await runsOf(tower))[0]?.state).not.toBe('moved');

  bundle.open();

  const next = await eventually(async () => (await runsOf(tower))[1]);

  expect((await runsOf(tower))[0]?.state).toBe('moved');
  expect((await itemOf(mac, next.instance?.key ?? '')).item).toBeDefined();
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

  // Done once the clone is a project there and the start that waited on it has finished.
  const cloned = async () => {
    cloning.open();
    await eventually(async () =>
      JSON.stringify(await mac.projects.readProjects()).includes(join(cloneFolder, 'site')),
    );
    await eventually(() => startsSettled(mac));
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

// An instance whose branches can't be fetched: Git fails on its side.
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

  // It settles waiting, so the move fetches its branch rather than the hand-back.
  runGate.askOnMove = true;

  const mend = breakBundles(MAC);

  await tower.split.moveRun('PROJ-1', 'API part', TOWER);
  await eventually(async () => (await runsOf(tower))[0]?.note?.startsWith("It wasn't moved"));
  expect(await runsOf(tower)).toHaveLength(1);
  expect((await runsOf(tower))[0]?.state).not.toBe('moved');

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
  // The new run, whose start failed on Mac, is told to stop there too.
  expect(stops.count).toBeGreaterThan(0);

  // The conversation that split hears it, so nothing is left without anyone knowing.
  await eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.some(
      (message) => message.run?.key === run.key && message.run.state === 'stopped',
    ),
  );
}, 60_000);

test('a run stopped while its new instance clones never brings its branch there', async () => {
  const { folder, tower: home } = await checkouts();
  const { cloned } = await cloningMac(folder, home);
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  await commitOnBranch(tower, run.key, home, 'PROJ-1-moving');
  await tower.split.moveRun('PROJ-1', 'API part', MAC);

  // Once Mac is cloning for the new run, the owner stops the part, whether or not Tower has noted
  // the new run yet: either way it is called off.
  await eventually(async () => (await readdir(join(folder, 'clones'))).includes('site'));
  await tower.split.stopRun('PROJ-1', 'API part');

  // Tower would refuse the branch now anyway; Mac, told the run stopped, doesn't even ask.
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
    git(join(folder, 'clones', 'site'), 'rev-parse', '--verify', 'PROJ-1-moving'),
  ).toThrow();
  expect(await runsOf(tower)).toEqual([expect.objectContaining({ state: 'stopped' })]);
}, 60_000);

// The action a run request to an instance asks for, read without using up the request.
const actionOf = async (request: Request) => {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined);

  return body && typeof body === 'object' && 'action' in body ? body.action : undefined;
};

test('a message naming a move by its line neither finishes nor holds up a real one', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);
  const key = run.instance?.key ?? '';

  // The owner writes a line like a move's to the run on Mac. It answers with a question, so it
  // keeps waiting, and its looks carry that line.
  runGate.askOnMove = true;
  await mac.conversations.message(key, 'Note.\nMove: api-part-moved', 'followUp', 'owner-4', []);
  await settle(mac, key);

  // Mac holds the message asking the run to wrap up, while Tower's watcher keeps looking.
  const serve = peers.get(MAC);
  const wrapUp = gate();
  let holding = false;
  let looks = 0;

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    const action = await actionOf(request);

    if (action === 'message') {
      holding = true;
      await wrapUp.held;
    }

    if (action === 'look' && holding) looks += 1;

    return serve(request);
  });

  const moving = tower.split.moveRun('PROJ-1', 'API part', TOWER);

  // Two looks after the move began, with the forged line in each: neither finishes it.
  await eventually(() => looks >= 2);
  expect(await runsOf(tower)).toEqual([expect.objectContaining({ key: run.key })]);

  wrapUp.open();
  await moving;
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');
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

  // Mac's answer to the start reaches Tower only once Mac has asked Tower for the branch.
  peers.set(MAC, async (request) => {
    const start = (await actionOf(request)) === 'start';
    const response = await macServe(request);

    if (start) await carried.held;

    return response;
  });
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await eventually(async () => (await runsOf(tower))[0]?.state === 'moved');
  expect(git(there, 'rev-parse', 'PROJ-1-api')).toBe(head);
}, 60_000);

test('a start Mac does not answer is asked again rather than given up', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);

  await waitingRun(tower);

  const serve = peers.get(MAC);
  let turnedAway = false;

  if (!serve) throw new Error('Mac is not open.');

  // Mac is busy the first time it's asked to start the new run, as a timed out start would be.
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
  const { folder, tower: home } = await checkouts();
  const { cloned } = await cloningMac(folder, home);
  const tower = await openTower(home, HERE);
  const run = await waitingRun(tower);

  await commitOnBranch(tower, run.key, home, 'PROJ-1-moving');
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await eventually(async () => (await readdir(join(folder, 'clones'))).includes('site'));
  await tower.chats.remove('PROJ-1');

  const serve = peers.get(TOWER);
  let asked = 0;

  if (!serve) throw new Error('Tower is not open.');

  peers.set(TOWER, (request) => {
    if (request.url.endsWith(LINK_RUN_BUNDLE_PATH)) asked += 1;

    return serve(request);
  });
  await cloned();

  // Released before its clone finished: it never asks for its branch, and never starts.
  expect(asked).toBe(0);
  expect(() =>
    git(join(folder, 'clones', 'site'), 'rev-parse', '--verify', 'PROJ-1-moving'),
  ).toThrow();
}, 60_000);

test("a clone that fails on Mac says so plainly, without Mac's own paths", async () => {
  const { folder, tower: home } = await checkouts();
  const cloneFolder = join(folder, 'clones');

  await mkdir(cloneFolder);
  await openMac(
    undefined,
    { cloneFolder },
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
    note: "faux/not-there isn't signed in on this instance.",
  });
}, 60_000);

// Mac with a clone folder and a clone that fails until the owner puts its cause right.
const fixableMac = async (folder: string, home: string) => {
  const cloneFolder = join(folder, 'clones');
  const state = { fixed: false, tries: 0 };

  await mkdir(cloneFolder);

  const clone: CloneRepository = async (_address, target) => {
    state.tries += 1;

    if (!state.fixed) throw new WorkflowControlError('unavailable', "Git couldn't clone it.");

    git(folder, 'clone', '-q', home, target);
    git(target, 'remote', 'set-url', 'origin', 'git@github.com:acme/site.git');
  };

  const mac = await openMac(undefined, { cloneFolder }, { cloneRepository: clone });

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
  const { folder, tower: home } = await checkouts();
  const { mac, state } = await fixableMac(folder, home);
  const tower = await openTower(home);

  await tower.split.startSplit('PROJ-1');
  expect((await failedRun(tower))?.note).toBe("Cloning failed: Git couldn't clone it.");

  // The owner signs Git in, and splits the ticket again: the same part, under the same key on Mac.
  state.fixed = true;
  await tower.chats.remove('PROJ-1');
  await tower.jira.createTicket({ key: 'PROJ-1', summary: 'Split it', description: '' });
  await settle(tower, 'PROJ-1');

  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await eventually(async () => (await itemOf(mac, run?.instance?.key ?? '')).item);
  expect(state.tries).toBe(2);
}, 60_000);

test('the same start sent again after it failed says so again, and tries nothing', async () => {
  const { folder, tower: home } = await checkouts();
  const { state } = await fixableMac(folder, home);
  const tower = await openTower(home);
  const serve = peers.get(MAC);
  let lost = false;

  if (!serve) throw new Error('Mac is not open.');

  // Mac's answer to the first start is lost on the way back, so Tower sends the same start again.
  peers.set(MAC, async (request) => {
    const start = (await actionOf(request)) === 'start';
    const response = await serve(request);

    if (!start || lost) return response;

    lost = true;

    return Response.json({ error: 'Lost.' }, { status: 503 });
  });
  await tower.split.startSplit('PROJ-1');
  await eventually(() => state.tries === 1);

  // Fixed meanwhile, but this is the same try, which already failed.
  state.fixed = true;
  await eventually(async () => {
    await tower.split.startSplit('PROJ-1');

    return (await runsOf(tower))[0]?.state === 'failed';
  });
  expect((await runsOf(tower))[0]?.note).toBe("Cloning failed: Git couldn't clone it.");
  expect(state.tries).toBe(1);
}, 60_000);

// Counts the stops Mac is sent from here on.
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

  // The start is on its way to Mac when the owner stops the run, and arrives after the stop.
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

test('a move Mac never answers says it waits, then gives up and stops the new run there', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, HERE);

  await waitingRun(tower);

  const stops = countStops();
  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) =>
    (await actionOf(request)) === 'start'
      ? Response.json({ error: 'Away.' }, { status: 503 })
      : serve(request),
  );
  await tower.split.moveRun('PROJ-1', 'API part', MAC);
  await eventually(
    async () =>
      (await runsOf(tower))[0]?.note ===
      'Waiting for Mac to take it. Stop the run to call the move off.',
  );
  // Ten minutes on the moving Harness clock take about 12 seconds.
  await eventually(
    async () => (await runsOf(tower))[0]?.note?.startsWith("Mac didn't answer for 10 minutes"),
    { timeout: 45_000 },
  );
  expect(await runsOf(tower)).toHaveLength(1);
  expect(stops.count).toBeGreaterThan(0);
}, 60_000);

test('a run on Mac kept from moving still brings its branch home', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const run = await waitingRun(tower);
  const head = await commitOnBranch(mac, run.instance?.key ?? '', there, 'PROJ-1-api');

  // Changes it never commits keep it from moving.
  await Bun.write(join(there, 'loose.txt'), 'not committed\n');
  await tower.split.moveRun('PROJ-1', 'API part', TOWER);
  await eventually(async () => (await runsOf(tower))[0]?.note?.includes("didn't commit"));

  const [kept] = await eventually(async () => {
    const runs = await runsOf(tower);

    return runs[0]?.state === 'handed-back' ? runs : undefined;
  });

  expect(kept?.branch).toBe('PROJ-1-proj-1-api');
  expect(git(home, 'rev-parse', 'PROJ-1-proj-1-api')).toBe(head);
}, 60_000);
