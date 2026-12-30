import { afterEach, expect, test } from 'bun:test';
import { mkdir, utimes } from 'node:fs/promises';
import { join } from 'node:path';

import type { TaskId } from '@earendil-works/pi-durable';
import { needsOwner } from '@visor/shared/chats/ticket';
import { LINK_REPOSITORY_PATH, LINK_RUN_PATH } from '@visor/shared/link/link';
import {
  DEFAULT_WORKFLOW,
  runStages,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createChatRemovalRoutes } from '~/server/chats/route';
import { gitAt } from '~/server/git/repo.fixture';
import { BoardDoc, requireItem } from '~/server/workflow/documents';

import { SplitDoc } from './documents';
import {
  closePeers,
  context,
  holdCheckouts,
  itemOf,
  MAC,
  MAC_FLOW,
  openMac,
  openTower,
  peers,
  runGate,
  settle,
  TELL_TWICE,
  TOWER,
  towerSigned,
} from './peer-runs.fixture';

const pathOf = ({ url }: Request) => new URL(url).pathname;

const checkouts = holdCheckouts();

const unrecognized = () => Response.json({ error: 'Unknown linked instance.' }, { status: 401 });

afterEach(closePeers);

test('a part runs on another instance with its workflow, reports back, and its branch comes home', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);

  expect((await tower.conversations.snapshot('PROJ-1')).split?.proposal?.lines[0]?.instance).toBe(
    MAC,
  );

  const started = await tower.split.startSplit('PROJ-1');
  const again = await tower.split.startSplit('PROJ-1');
  const [run] = started?.runs ?? [];

  expect(run?.instance).toMatchObject({ url: MAC, name: 'Mac' });
  expect(again?.runs).toEqual(started?.runs);

  const key = run?.instance?.key ?? '';

  expect((await itemOf(mac, key)).item).toMatchObject({
    workflow: MAC_FLOW.id,
    stagePlan: runStages(
      workflowLookup({ workflow: DEFAULT_WORKFLOW, workflows: [MAC_FLOW], orchestrator: true })(
        MAC_FLOW.id,
      ),
    ).map((stage) => stage.id),
    runOf: { key: 'PROJ-1', stem: 'PROJ-1', instance: { url: TOWER } },
    origin: 'agent',
    sourceRepo: there,
  });
  expect(
    Object.keys((await mac.harness.snapshot(BoardDoc, mac.root.id, context))?.tickets ?? {}),
  ).toEqual([key]);

  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );

  const waiting = await tower.conversations.snapshot('PROJ-1');

  expect(waiting.ticket.runsWaiting?.[0]).toMatchObject({ instance: { url: MAC, key } });
  expect(waiting.ticket.runs?.[0]).toMatchObject({ state: 'waiting', instance: { url: MAC } });

  const provider = (await mac.conversations.snapshot(key)).ticket.provider;

  expect(provider).toBeTruthy();
  expect(waiting.ticket.runs?.[0]?.provider).toBe(provider);
  expect(needsOwner(waiting.ticket)).toBe(true);
  expect(needsOwner((await mac.conversations.snapshot(key)).ticket)).toBe(false);

  gitAt(there, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(there, 'a.txt'), 'two\n');
  gitAt(there, 'commit', '-q', '-am', 'The API part');
  gitAt(there, 'checkout', '-q', 'main');

  const { id } = await itemOf(mac, key);

  await mac.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = 'PROJ-1-api';
    item.workspace = there;
  }, context);
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);

  await eventually(async () =>
    (await mac.conversations.snapshot(key)).messages.some((message) =>
      message.text.includes('Use v2.'),
    ),
  );
  expect((await itemOf(mac, key)).item?.passed).toEqual(['owner-1']);
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.stage === 'combine',
  );

  const split = await tower.split.readSplit('PROJ-1');

  expect(split?.runs[0]).toMatchObject({ state: 'handed-back', branch: 'PROJ-1-api-mac' });
  expect(gitAt(home, 'rev-parse', 'PROJ-1-api-mac')).toBe(gitAt(there, 'rev-parse', 'PROJ-1-api'));
  expect((await itemOf(mac, key)).item?.runOf?.state).toBe('handed-back');
}, 60_000);

test('a run is heard of the moment it asks and the moment it hands back, long before it is looked at again', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, undefined, { timings: { pollMs: 10 * 60_000 } });

  await tower.split.startSplit('PROJ-1');
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);
  await eventually(
    async () => (await tower.split.readSplit('PROJ-1'))?.runs[0]?.state === 'handed-back',
  );
}, 60_000);

test('a run that hands back before its answer is known to have arrived still moves the work on', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';
  const serve = peers.get(MAC);
  let finished = false;
  let answered = false;
  let looks = 0;

  if (!serve) throw new Error('Mac is not open.');

  const { id } = await itemOf(tower, 'PROJ-1');
  const { id: runId } = await itemOf(mac, key);

  gitAt(there, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(there, 'a.txt'), 'two\n');
  gitAt(there, 'commit', '-q', '-am', 'The API part');
  gitAt(there, 'checkout', '-q', 'main');
  await mac.harness.commit(async (tx) => {
    const item = await requireItem(tx, runId ?? ('' as never));

    item.branch = 'PROJ-1-api';
    item.workspace = there;
  }, context);

  const storedRun = async () =>
    id ? (await tower.harness.snapshot(SplitDoc, id, context))?.runs[0] : undefined;

  await eventually(async () => {
    const stored = await storedRun();

    return stored && stored.state === 'waiting' && stored.reported;
  });
  await settle(tower, 'PROJ-1');

  const watcher = Number((await storedRun())?.watcher) as TaskId;

  peers.set(MAC, async (request) => {
    const { action } = z
      .looseObject({ action: z.optional(z.string()) })
      .parse(await request.clone().json());

    if (action === 'look' && finished) looks += 1;

    if (action === 'look' && answered) await settle(tower, 'PROJ-1');

    const response = await serve(request);

    if (action !== 'message') return response;

    await eventually(async () => (await itemOf(mac, key)).item?.status === 'completed');
    finished = true;
    await eventually(
      async () =>
        looks > 1 || (await tower.harness.getTask(watcher, context))?.state.status === 'terminal',
    );

    answered = true;

    return response;
  });

  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.stage === 'combine',
  );
  expect(gitAt(home, 'branch', '--list', '--format=%(refname:short)', 'PROJ-1-api-mac*')).toBe(
    'PROJ-1-api-mac',
  );
}, 30_000);

test('a message its instance refuses leaves a run that handed back as it was', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const serve = peers.get(MAC);
  const stateNow = async () => (await tower.split.readSplit('PROJ-1'))?.runs[0]?.state;

  if (!run || !serve) throw new Error('Mac is not open.');

  await eventually(async () => (await stateNow()) === 'waiting');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);
  await eventually(async () => (await stateNow()) === 'handed-back');
  await settle(tower, 'PROJ-1');

  const asked: string[] = [];

  peers.set(MAC, async (request) => {
    const { action } = z.looseObject({ action: z.string() }).parse(await request.clone().json());

    asked.push(action);

    return Response.json({ refused: 'That conversation is gone.' });
  });

  await tower.conversations.message('PROJ-1', 'Tell API part: Use v3.', 'followUp', 'owner-2', []);
  await settle(tower, 'PROJ-1');
  expect(await stateNow()).toBe('handed-back');
  expect(asked).toEqual(['message']);
}, 30_000);

test("a split named by its title, as a chat's is, names the run's branch, its landing and the combined branch so", async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const stem = 'note-split-f8ff';
  const { id: towerId } = await itemOf(tower, 'PROJ-1');

  if (!towerId) throw new Error('Tower has no PROJ-1.');

  await tower.harness.commit(async (tx) => {
    (await tx.doc(SplitDoc, towerId)).stem = stem;
  }, context);

  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  expect((await itemOf(mac, key)).item?.runOf?.stem).toBe(stem);
  await eventually(async () =>
    (await mac.conversations.snapshot(key)).messages.some((message) =>
      message.text.includes(`Name your branch \`${stem}-\``),
    ),
  );

  gitAt(there, 'checkout', '-q', '-b', `${stem}-api`);
  await Bun.write(join(there, 'a.txt'), 'two\n');
  gitAt(there, 'commit', '-q', '-am', 'The API part');
  gitAt(there, 'checkout', '-q', 'main');

  const { id } = await itemOf(mac, key);

  await mac.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = `${stem}-api`;
    item.workspace = there;
  }, context);
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.stage === 'combine',
  );

  expect((await tower.split.readSplit('PROJ-1'))?.runs[0]?.branch).toBe(`${stem}-api-mac`);
  expect(
    (await tower.conversations.snapshot('PROJ-1')).messages.some((message) =>
      message.text.includes(`\`${stem}-combined\``),
    ),
  ).toBe(true);
}, 60_000);

test('the same answer given to two questions reaches a run on another instance both times', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  await settle(tower, 'PROJ-1');

  await tower.conversations.message(
    'PROJ-1',
    `${TELL_TWICE}Yes, go ahead.`,
    'followUp',
    'owner-1',
    [],
  );

  await eventually(
    async () =>
      (await mac.conversations.snapshot(key)).messages.filter(({ text }) =>
        text.includes('Yes, go ahead.'),
      ).length === 2,
  );
}, 60_000);

test('two messages to one run at once leave it watched once', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  await tower.split.startSplit('PROJ-1');
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  await settle(tower, 'PROJ-1');

  const serve = peers.get(MAC);
  const working = Promise.withResolvers<void>();
  let arrived = 0;

  if (!serve) throw new Error('Mac is not open.');

  runGate.held = working.promise;
  peers.set(MAC, async (request) => {
    const { action } = z
      .looseObject({ action: z.optional(z.string()) })
      .parse(await request.clone().json());

    const response = await serve(request);

    if (action === 'message') {
      arrived += 1;
      await eventually(() => arrived === 2);
    }

    return response;
  });

  await tower.conversations.message('PROJ-1', 'Tell API part: Go on.', 'followUp', 'owner-1', []);
  await eventually(() => arrived === 1);
  await tower.split.moveRun('PROJ-1', 'API part', TOWER);
  await settle(tower, 'PROJ-1');

  const { items } = await tower.harness.commit(
    (tx) => tx.scanTasks({ kind: 'durable.run-report' }, 20),
    context,
  );

  working.resolve();
  expect(items.filter(({ state }) => state.status !== 'terminal')).toHaveLength(1);
}, 60_000);

const turnedAway = async (times: number) => {
  let looks = 0;

  peers.set(MAC, (request) => {
    if (pathOf(request) === LINK_RUN_PATH) looks += 1;

    return unrecognized();
  });
  await eventually(() => looks >= times);
};

const HOUR = 60 * 60_000;

test.each(['working', 'waiting'] as const)(
  "a run that is %s fails, and is reported, once its instance hasn't recognized this one for a day",
  async (state) => {
    const { tower: home, mac: there } = await checkouts();

    let ahead = 0;
    const now = () => Date.now() + ahead;

    await openMac(there, {}, { now });

    const tower = await openTower(home, undefined, { now });
    const serve = peers.get(MAC);
    const held = Promise.withResolvers<void>();

    if (!serve) throw new Error('Mac is not open.');

    if (state === 'working') runGate.held = held.promise;

    await tower.split.startSplit('PROJ-1');

    const run = async () => (await tower.split.readSplit('PROJ-1'))?.runs[0];
    const answered = async () => (await run())?.state === state && !(await run())?.note;

    await eventually(answered);
    await turnedAway(3);
    ahead += 23 * HOUR;
    await turnedAway(3);
    expect((await run())?.state).toBe(state);

    let looks = 0;

    peers.set(MAC, (request) => {
      if (pathOf(request) === LINK_RUN_PATH) looks += 1;

      return serve(request);
    });
    await eventually(() => looks > 1);
    await turnedAway(3);
    ahead += 2 * HOUR;
    await turnedAway(3);
    expect((await run())?.state).toBe(state);

    ahead += 23 * HOUR;
    await eventually(async () => (await run())?.state === 'failed');
    expect((await run())?.note).toStartWith("Mac doesn't recognize this instance.");
    await eventually(async () =>
      (await tower.conversations.snapshot('PROJ-1')).messages.some(
        (message) =>
          message.run?.state === 'failed' &&
          message.text.startsWith("Mac doesn't recognize this instance."),
      ),
    );
    held.resolve();
  },
  60_000,
);

test("a run says while its instance doesn't recognize this one, and not once it does", async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);
  const serve = peers.get(MAC);
  const held = Promise.withResolvers<void>();

  if (!serve) throw new Error('Mac is not open.');

  runGate.held = held.promise;
  await tower.split.startSplit('PROJ-1');

  const run = async () => (await tower.split.readSplit('PROJ-1'))?.runs[0];

  peers.set(MAC, unrecognized);
  await eventually(async () => (await run())?.note?.includes("doesn't recognize this instance"));
  expect((await run())?.state).toBe('working');

  peers.set(MAC, serve);
  await eventually(async () => !(await run())?.note);
  expect((await run())?.state).toBe('working');

  held.resolve();
  await eventually(async () => (await run())?.state === 'waiting');

  await turnedAway(3);
  expect((await run())?.state).toBe('waiting');
}, 60_000);

test('Start still starts a part on an instance too old to say whether it has the repository', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, (request) =>
    new URL(request.url).pathname === LINK_REPOSITORY_PATH
      ? Response.json({ error: 'Not found.' }, { status: 404 })
      : serve(request),
  );

  const tower = await openTower(home);
  const lines = (await tower.split.readSplit('PROJ-1'))?.proposal?.lines ?? [];

  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    online: true,
    repository: 'unknown',
  });
  expect((await tower.split.startSplit('PROJ-1', lines))?.runs[0]?.instance?.key).toBeTruthy();
}, 30_000);

test('a part whose instance is away stays startable, and one too old to know runs fails saying so', async () => {
  const { tower: home, mac: there } = await checkouts();
  const tower = await openTower(home);

  const away = (await tower.split.startSplit('PROJ-1'))?.runs[0];

  expect(away).toMatchObject({
    state: 'working',
    note: expect.stringContaining("Mac didn't answer"),
  });
  expect(away?.instance?.key).toBeUndefined();
  expect((await tower.conversations.snapshot('PROJ-1')).ticket.stage).toBe('split');

  peers.set(MAC, unrecognized);
  expect((await tower.split.startSplit('PROJ-1'))?.runs[0]).toMatchObject({
    state: 'working',
    note: expect.stringContaining("Mac doesn't recognize this instance."),
  });

  peers.set(MAC, () => Response.json({ error: 'Endpoint not found.' }, { status: 404 }));

  const old = (await tower.split.startSplit('PROJ-1'))?.runs[0];

  expect(old).toMatchObject({
    state: 'failed',
    note: 'Mac needs updating before it can run parts of a split.',
  });

  await openMac(there);
  expect((await tower.split.startSplit('PROJ-1'))?.runs[0]?.state).toBe('failed');
}, 30_000);

test("the owner's Start refuses, starting nothing, while a part's instance can't take it", async () => {
  const { tower: home, mac: there } = await checkouts();
  const tower = await openTower(home);
  const lines = (await tower.split.readSplit('PROJ-1'))?.proposal?.lines ?? [];

  const untouched = async () => {
    const split = await tower.split.readSplit('PROJ-1');

    expect(split?.proposal?.lines).toEqual(lines);
    expect(split?.runs).toEqual([]);
    expect((await tower.conversations.snapshot('PROJ-1')).ticket.stage).toBe('split');
  };

  await expect(tower.split.startSplit('PROJ-1', lines)).rejects.toThrow(
    "Mac didn't answer. Wait until it does, or pick another instance.",
  );
  await untouched();

  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({ online: false });

  peers.set(MAC, unrecognized);
  await expect(tower.split.startSplit('PROJ-1', lines)).rejects.toThrow(
    "Mac doesn't recognize this instance. Check that both computers' clocks are right and that they're still linked. Or pick another instance.",
  );
  await untouched();

  await openMac(undefined);
  await expect(tower.split.startSplit('PROJ-1', lines)).rejects.toThrow(
    "hasn't got github.com/acme/site and can't clone it. Add it as a project on",
  );
  await untouched();

  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    online: true,
    repository: 'missing',
  });

  await openMac(there);
  expect((await tower.split.startSplit('PROJ-1', lines))?.runs[0]?.instance?.key).toBeTruthy();
}, 30_000);

test('a chat part on another instance goes by its title there, not its brief', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);

  const tower = await openTower(home, [
    {
      title: 'Note from Mac',
      brief: 'Goal: write a note.\nThen stop.',
      chat: true,
      instance: 'Mac',
    },
  ]);

  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  expect((await itemOf(mac, run?.instance?.key ?? '')).item?.summary).toBe('Note from Mac');
}, 30_000);

test('removing the orchestrator with its runs removes them here and there, and only releases them otherwise', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);

  const tower = await openTower(home, [
    { title: 'Here part', brief: 'Write it here.', chat: true },
    { title: 'API part', brief: 'Change the API.', instance: 'Mac' },
  ]);

  const [here, away] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const removable = (await tower.chats.removableRuns('PROJ-1')).runs.map((run) => run.key);

  expect(removable).toEqual([here?.key, away?.key]);

  await expect(
    tower.chats.remove('PROJ-1', { runs: true, seen: [here?.key ?? ''] }),
  ).rejects.toThrow('Its runs changed since you looked.');
  expect((await itemOf(tower, 'PROJ-1')).id).toBeDefined();

  const removed = await mountRoutes('/api', createChatRemovalRoutes(tower.chats)).request(
    '/api/tickets/PROJ-1/remove',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runs: true, seen: removable }),
    },
  );

  expect(await removed.json()).toEqual({ ok: true, stayed: [] });
  expect((await itemOf(tower, 'PROJ-1')).id).toBeUndefined();
  expect((await itemOf(tower, here?.key ?? '')).id).toBeUndefined();
  expect((await itemOf(mac, away?.instance?.key ?? '')).id).toBeUndefined();
}, 30_000);

test('removing the orchestrator with its runs takes a moved run and the one carrying it on', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, [
    { title: 'Old part', brief: 'Start it.', chat: true },
    { title: 'New part', brief: 'Carry it on.', chat: true },
  ]);

  const [old, next] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const { id } = await itemOf(tower, 'PROJ-1');

  if (!old || !next || !id) throw new Error('The split never started.');

  await tower.harness.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, id);
    const moved = split.runs.find((run) => run.key === old.key);
    const carrying = split.runs.find((run) => run.key === next.key);

    if (!moved || !carrying) throw new Error('The split is missing its runs.');

    moved.state = 'moved';
    moved.move = {
      url: '',
      name: 'Tower',
      line: carrying.line,
      token: 'move',
      next: { ...carrying },
    };
    split.runs = split.runs.filter((run) => run !== carrying);
  }, context);

  const removable = (await tower.chats.removableRuns('PROJ-1')).runs;

  expect(removable.map((run) => run.key)).toEqual([old.key, next.key]);
  expect(
    await tower.chats.remove('PROJ-1', { runs: true, seen: removable.map((run) => run.key) }),
  ).toEqual([]);
  expect((await itemOf(tower, old.key)).id).toBeUndefined();
  expect((await itemOf(tower, next.key)).id).toBeUndefined();
}, 30_000);

test('removing the orchestrator alone leaves its runs as conversations of their own', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const routes = mountRoutes('/api', createChatRemovalRoutes(tower.chats));

  const listed = (await (await routes.request('/api/tickets/PROJ-1/remove')).json()) as {
    runs: { key: string }[];
  };

  const removed = await routes.request('/api/tickets/PROJ-1/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runs: false, seen: listed.runs.map((each) => each.key) }),
  });

  expect(listed.runs.map((each) => each.key)).toEqual([run?.key]);
  expect(removed.status).toBe(200);
  expect(await removed.json()).toEqual({ ok: true, stayed: [] });
  expect((await itemOf(tower, 'PROJ-1')).id).toBeUndefined();

  const { item } = await itemOf(mac, run?.instance?.key ?? '');

  expect(item).toBeDefined();
  expect(item?.runOf).toBeUndefined();
}, 30_000);

test("an instance that isn't answering keeps its run, and the rest still go", async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  await tower.split.startSplit('PROJ-1');
  peers.delete(MAC);

  expect(await tower.chats.remove('PROJ-1', { runs: true })).toEqual([
    "Mac isn't answering, so API part stays there.",
  ]);
  expect((await itemOf(tower, 'PROJ-1')).id).toBeUndefined();
}, 30_000);

const UNRECOGNIZED =
  "Mac doesn't recognize this instance. Check that both computers' clocks are right and that they're still linked.";

test("removing or stopping a run on an instance that doesn't recognize this one says so", async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  await tower.split.startSplit('PROJ-1');
  peers.set(MAC, unrecognized);

  expect((await tower.split.stopRun('PROJ-1', 'API part'))?.runs[0]).toMatchObject({
    state: 'stopped',
    note: `${UNRECOGNIZED} It may still be running there; it counts as stopped here.`,
  });
  expect(await tower.chats.remove('PROJ-1', { runs: true })).toEqual([
    `${UNRECOGNIZED} API part stays there.`,
  ]);
}, 30_000);

test('an instance on an older version only releases its run, and the removal says so', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    const body: unknown = request.method === 'POST' ? await request.clone().json() : undefined;

    if (!body || typeof body !== 'object' || !('remove' in body)) return serve(request);

    const { remove: _, ...older } = body;
    const text = JSON.stringify(older);

    return serve(
      new Request(request, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...towerSigned(pathOf(request), text) },
        body: text,
      }),
    );
  });

  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  expect(await tower.chats.remove('PROJ-1', { runs: true })).toEqual([
    'Mac needs updating to remove a run, so API part stays there as a conversation of its own.',
  ]);

  const { item } = await itemOf(mac, run?.instance?.key ?? '');

  expect(item).toBeDefined();
  expect(item?.runOf).toBeUndefined();
}, 30_000);

test('a released run never starts again as a run, nor goes with a later remove', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  let first: { url: string; body: Record<string, unknown> } | undefined;

  peers.set(MAC, async (request) => {
    const body: unknown = request.method === 'POST' ? await request.clone().json() : undefined;

    const start = z.looseObject({ action: z.literal('start') }).safeParse(body);

    if (!first && start.success) first = { url: request.url, body: start.data };

    return serve(request);
  });

  const lines = [{ title: 'Note from Mac', brief: 'Write a note.', chat: true, instance: 'Mac' }];
  const tower = await openTower(home, lines);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  await tower.chats.remove('PROJ-1');

  if (!first) throw new Error('Tower never asked Mac to start the run.');

  const ask = async (body: Record<string, unknown>): Promise<unknown> => {
    const text = JSON.stringify(body);

    const request = new Request(first?.url ?? '', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...towerSigned(pathOf(new Request(first?.url ?? '')), text),
      },
      body: text,
    });

    return (await serve(request)).json();
  };

  expect(await ask(first.body)).toMatchObject({
    refused: expect.stringContaining('stands on its own here now'),
  });
  expect(await ask({ ...first.body, action: 'release', remove: true })).toMatchObject({
    refused: expect.any(String),
  });

  const { item } = await itemOf(mac, key);

  expect(item).toMatchObject({ summary: 'Note from Mac' });
  expect(item?.runOf).toBeUndefined();
}, 30_000);

test('a part on another instance stops there', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await tower.split.stopRun('PROJ-1', 'API part');
  expect((await itemOf(mac, run?.instance?.key ?? '')).item?.runOf?.state).toBe('stopped');
}, 30_000);

test('a part counts as stopped here when its instance can not be reached', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  await tower.split.startSplit('PROJ-1');
  peers.delete(MAC);

  const stopped = await tower.split.stopRun('PROJ-1', 'API part');

  expect(stopped?.runs[0]).toMatchObject({
    state: 'stopped',
    note: expect.stringContaining("Mac didn't answer"),
  });
}, 30_000);

test('a part whose branch can never come home fails, saying why', async () => {
  const { folder: directory, tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  const elsewhere = join(directory, 'elsewhere');

  gitAt(directory, 'clone', '-q', there, elsewhere);
  gitAt(elsewhere, 'remote', 'set-url', 'origin', 'git@github.com:acme/other.git');
  gitAt(elsewhere, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(elsewhere, 'a.txt'), 'two\n');
  gitAt(elsewhere, 'commit', '-q', '-am', 'The API part');

  const { id } = await itemOf(mac, key);

  await mac.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = 'PROJ-1-api';
    item.workspace = elsewhere;
  }, context);
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);

  await eventually(async () =>
    (await tower.split.readSplit('PROJ-1'))?.runs[0]?.note?.includes('another repository'),
  );

  expect((await tower.split.readSplit('PROJ-1'))?.runs[0]?.state).toBe('failed');
}, 60_000);

test("a peer run counts as having uncommitted changes while git can't say", async () => {
  const { folder: directory, tower: home, mac: there } = await checkouts();
  const workspace = join(directory, 'unreadable');
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const { id } = await itemOf(mac, run?.instance?.key ?? '');

  await mkdir(workspace);
  await Bun.write(join(workspace, '.git'), 'gitdir: /nowhere\n');
  await mac.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.workspace = workspace;
  }, context);

  const look = await mac.peerRuns.runFor(
    { url: TOWER, name: 'Tower' },
    { action: 'look', origin: 'PROJ-1', run: run?.key ?? '' },
  );

  expect(look).toMatchObject({ look: { dirty: true } });
}, 30_000);

test('looking at a peer run never runs a clean filter configured in its workspace', async () => {
  const { folder: directory, tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';
  const marker = join(directory, 'peer-run-filter-ran');
  const later = new Date(Date.now() + 60_000);

  await Bun.write(join(there, '.gitattributes'), '* filter=a=b\n');
  gitAt(there, 'add', '.gitattributes');
  gitAt(there, 'commit', '-q', '-m', 'Add filter attribute');
  gitAt(there, 'config', 'filter.a=b.clean', `touch '${marker}' && cat`);
  await utimes(join(there, 'a.txt'), later, later);

  const { id } = await itemOf(mac, key);

  await mac.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.workspace = there;
  }, context);

  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  const body = JSON.stringify({ action: 'look', origin: 'PROJ-1', run: run?.key ?? '' });

  const response = await serve(
    new Request(`${MAC}${LINK_RUN_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...towerSigned(LINK_RUN_PATH, body) },
      body,
    }),
  );

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ key, look: expect.any(Object) });
  expect(await Bun.file(marker).exists()).toBe(false);
}, 30_000);
