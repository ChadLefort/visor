import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';

import { LINK_REPOSITORY_PATH } from '@visor/shared/link';
import { needsOwner } from '@visor/shared/types';
import { DEFAULT_WORKFLOW, runStages, workflowLookup } from '@visor/shared/workflow-config';
import { eventually } from '@visor/testing/eventually.fixture';

import { mountRoutes } from '@/lib/http/routes.fixture';
import { createChatRemovalRoutes } from '@/server/chats/route';
import { BoardDoc, requireItem } from '@/server/workflow/documents';

import { SplitDoc } from './documents';
import {
  checkouts,
  closePeers,
  context,
  git,
  itemOf,
  MAC,
  MAC_FLOW,
  openMac,
  openTower,
  peers,
  settle,
  TOWER,
  towerSigned,
} from './peer-runs.fixture';

const pathOf = ({ url }: Request) => new URL(url).pathname;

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

  // Mac follows its own workflow for the project, with its own plan, though its switch is off.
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

  // Its question reaches Tower, which needs the owner for it; on Mac it isn't in Needs you.
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );

  const waiting = await tower.conversations.snapshot('PROJ-1');

  expect(waiting.ticket.runsWaiting?.[0]).toMatchObject({ instance: { url: MAC, key } });
  expect(waiting.ticket.runs?.[0]).toMatchObject({ state: 'waiting', instance: { url: MAC } });

  // Its row on Tower shows the provider it runs on at Mac, as Mac said.
  const provider = (await mac.conversations.snapshot(key)).ticket.provider;

  expect(provider).toBeTruthy();
  expect(waiting.ticket.runs?.[0]?.provider).toBe(provider);
  expect(needsOwner(waiting.ticket)).toBe(true);
  expect(needsOwner((await mac.conversations.snapshot(key)).ticket)).toBe(false);

  // The run commits on its branch, then hears the owner's answer and hands back.
  git(there, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(there, 'a.txt'), 'two\n');
  git(there, 'commit', '-q', '-am', 'The API part');
  git(there, 'checkout', '-q', 'main');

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
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.stage === 'combine',
  );

  const split = await tower.split.readSplit('PROJ-1');

  expect(split?.runs[0]).toMatchObject({ state: 'handed-back', branch: 'PROJ-1-proj-1-api' });
  expect(git(home, 'rev-parse', 'PROJ-1-proj-1-api')).toBe(git(there, 'rev-parse', 'PROJ-1-api'));
  expect((await itemOf(mac, key)).item?.runOf?.state).toBe('handed-back');
}, 60_000);

test("a split named by its title, as a chat's is, names the run's branch, its landing and the combined branch so", async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const stem = 'note-split-f8ff';
  const { id: towerId } = await itemOf(tower, 'PROJ-1');

  if (!towerId) throw new Error('Tower has no PROJ-1.');

  // As a chat's split would have stored it at its first Start.
  await tower.harness.commit(async (tx) => {
    (await tx.doc(SplitDoc, towerId)).stem = stem;
  }, context);

  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  // Mac is told the name, and tells its run to use it.
  expect((await itemOf(mac, key)).item?.runOf?.stem).toBe(stem);
  await eventually(async () =>
    (await mac.conversations.snapshot(key)).messages.some((message) =>
      message.text.includes(`Name your branch \`${stem}-\``),
    ),
  );

  git(there, 'checkout', '-q', '-b', `${stem}-api`);
  await Bun.write(join(there, 'a.txt'), 'two\n');
  git(there, 'commit', '-q', '-am', 'The API part');
  git(there, 'checkout', '-q', 'main');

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

  // It lands under the split's name, and Combine is told to build on a branch named the same way.
  expect((await tower.split.readSplit('PROJ-1'))?.runs[0]?.branch).toBe(`${stem}-${stem}-api`);
  expect(
    (await tower.conversations.snapshot('PROJ-1')).messages.some((message) =>
      message.text.includes(`\`${stem}-combined\``),
    ),
  ).toBe(true);
}, 60_000);

test('Start still starts a part on an instance too old to say whether it has the repository', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  // Mac knows runs but not the repository question, which it refuses as a path it doesn't know.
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

  // Mac is offline: nothing starts, and Start can try again.
  const away = (await tower.split.startSplit('PROJ-1'))?.runs[0];

  expect(away).toMatchObject({
    state: 'working',
    note: expect.stringContaining("Mac didn't answer"),
  });
  expect(away?.instance?.key).toBeUndefined();
  expect((await tower.conversations.snapshot('PROJ-1')).ticket.stage).toBe('split');

  // An older Mac refuses a path it doesn't know as it refuses a stranger.
  peers.set(MAC, () => Response.json({ error: 'Unknown linked instance.' }, { status: 403 }));

  const old = (await tower.split.startSplit('PROJ-1'))?.runs[0];

  expect(old).toMatchObject({ state: 'failed', note: expect.stringContaining('need updating') });

  // Once failed it stays failed: a later Start doesn't try it again.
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

  // Mac is offline.
  await expect(tower.split.startSplit('PROJ-1', lines)).rejects.toThrow(
    "Mac didn't answer. Wait until it does, or pick another instance.",
  );
  await untouched();

  // What the card reads is kept a while, and still says Mac is away.
  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({ online: false });

  // Mac answers, but has no checkout and no clone folder.
  await openMac(undefined);
  await expect(tower.split.startSplit('PROJ-1', lines)).rejects.toThrow(
    "hasn't got github.com/acme/site and can't clone it. Add it as a project on",
  );
  await untouched();

  // The refused Start asked Mac afresh, so the card reads the same at once, not the kept answer.
  expect((await tower.split.runInstances(home)).instances[0]).toMatchObject({
    online: true,
    repository: 'missing',
  });

  // Once it has the repository, the same Start starts it.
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

  // Runs other than the ones the owner was shown are refused, and nothing goes.
  await expect(
    tower.chats.remove('PROJ-1', { runs: true, seen: [here?.key ?? ''] }),
  ).rejects.toThrow('Its runs changed since you looked.');
  expect((await itemOf(tower, 'PROJ-1')).id).toBeDefined();

  // Ticked, through the route the dialog uses.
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

  // The old run moved, and the run carrying it on is still getting ready, as a move leaves them.
  await tower.harness.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, id);
    const moved = split.runs.find((run) => run.key === old.key);
    const carrying = split.runs.find((run) => run.key === next.key);

    if (!moved || !carrying) return;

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

  // Through the routes the dialog uses: it reads the runs, then removes with the box left off.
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

test('an instance on an older version only releases its run, and the removal says so', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  // Mac reads the release as an older version does: without the remove it doesn't know.
  peers.set(MAC, async (request) => {
    const body: unknown = request.method === 'POST' ? await request.clone().json() : undefined;

    if (!body || typeof body !== 'object' || !('remove' in body)) return serve(request);

    const { remove: _, ...older } = body;
    const text = JSON.stringify(older);

    // Signed again as Tower would have signed the shorter request.
    return serve(
      new Request(request, {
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

  // What Tower asked Mac to start, to ask it again once Mac has let the run go.
  let first: { url: string; body: Record<string, unknown> } | undefined;

  peers.set(MAC, async (request) => {
    const body: unknown = request.method === 'POST' ? await request.clone().json() : undefined;

    if (!first && body && typeof body === 'object' && 'action' in body && body.action === 'start')
      first = { url: request.url, body: { ...body } };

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
  const { folder, tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  // The run's work is in a checkout of another repository, which its branch can't come from.
  const elsewhere = join(folder, 'elsewhere');

  git(folder, 'clone', '-q', there, elsewhere);
  git(elsewhere, 'remote', 'set-url', 'origin', 'git@github.com:acme/other.git');
  git(elsewhere, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(elsewhere, 'a.txt'), 'two\n');
  git(elsewhere, 'commit', '-q', '-am', 'The API part');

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
