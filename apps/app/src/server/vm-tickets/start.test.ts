import { afterEach, expect, it, spyOn } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { Todo } from '@visor/shared/todos/todo-list';
import { eventually } from '@visor/testing/eventually.fixture';

import { gitAt } from '~/server/git/repo.fixture';
import { storeLocalTask } from '~/server/local-tasks/local-tasks.fixture';
import {
  closePeers,
  holdCheckouts,
  itemOf,
  MAC_FLOW,
  said,
} from '~/server/orchestration/peer-runs.fixture';
import type { Transcript } from '~/server/orchestration/peer-runs.fixture';
import { openVmVisor } from '~/server/vm-runs/vm-visor.fixture';

import { closeOwners, openOwner } from './owner.fixture';

const KEY = 'PROJ-7';
const PULL = 'https://github.com/acme/site/pull/7';
const checkouts = holdCheckouts();

const releases: (() => void)[] = [];

afterEach(async () => {
  for (const release of releases.splice(0)) release();

  await closeOwners();
  await closePeers();
});

const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

const researching = ({ messages }: Transcript) => {
  const last = messages.findLast(({ role }) => role !== 'system');

  return last?.role === 'user' && said(last).includes('## Stage: research')
    ? call('stage', {
        action: 'finish',
        stage: 'research',
        outcome: 'completed',
        summary: 'Small.',
      })
    : fauxAssistantMessage('Done.');
};

const world = async (agent: (transcript: Transcript) => unknown = researching) => {
  const { mac: folder } = await checkouts();
  const vm = await openVmVisor(folder, { agent });
  const mac = await openOwner(folder, vm);

  gitAt(folder, 'remote', 'add', 'vm', `devvm-vm:${folder}`);

  const start = (key = KEY, how: { vm?: string | null } = {}) =>
    mac.app.jira.createTicket(
      { key, summary: 'Fix the cart', description: 'It forgets.' },
      mac.owner,
      how,
    );

  const ready = (key = KEY) =>
    eventually(async () => (await mac.listed(key))?.status === 'approval');

  const posted = () => vm.sent.filter(({ path }) => path === '/api/vm/tickets');

  return { folder, vm, mac, start, ready, posted };
};

it('starts a ticket in its project’s VM, after the branch it builds on', async () => {
  const { folder, vm, mac, start, ready, posted } = await world();
  const held = Promise.withResolvers<void>();

  vm.gate.held = held.promise;

  expect(await start()).toMatchObject({
    key: KEY,
    source: 'jira',
    kind: 'coding',
    status: 'running',
    summary: 'Fix the cart',
    stage: 'research',
    stages: [
      { id: 'research', name: 'Research' },
      { id: 'implement', name: 'Implement' },
    ],
    workspaceRuntime: 'vm',
    vm: folder,
  });
  expect((await mac.app.jira.boardKeys()).has(KEY)).toBe(true);
  await start();
  expect(await mac.waiting()).toEqual([KEY]);
  held.resolve();
  await ready();

  expect(posted()).toHaveLength(1);
  expect(await mac.cli.sends()).toEqual(['begin', 'end']);
  expect((await itemOf(mac.app, KEY)).item).toBeUndefined();
  expect((await itemOf(vm.app, KEY)).item).toMatchObject({
    source: 'jira',
    summary: 'Fix the cart',
    workflow: MAC_FLOW.id,
    mode: 'manual',
  });
  await eventually(async () => !(await mac.grant(KEY))?.behind);
  expect(await mac.grant(KEY)).toEqual({
    vm: folder,
    project: folder,
    repository: 'github.com/acme/site',
    workflow: MAC_FLOW.id,
    mode: 'manual',
    branches: [],
  });
  await eventually(async () => (await mac.waiting()).length === 0);

  expect((await start()).status).toBe('approval');
  expect(posted()).toHaveLength(1);
});

it('runs a ticket here when the start says so, or once it runs here already', async () => {
  const { vm, mac, start } = await world();

  expect((await start(KEY, { vm: null })).workspaceRuntime).toBe('host');
  expect((await start()).workspaceRuntime).toBe('host');
  expect((await itemOf(mac.app, KEY)).item?.workspaceRuntime).toBe('host');
  expect(await mac.grant(KEY)).toBeUndefined();
  expect(vm.state.opening).toBe(0);
});

it('brings the tickets of one project in one after another', async () => {
  const { mac, start, ready } = await world();

  await Promise.all([start(), start('PROJ-8'), start('PROJ-9')]);
  await Promise.all([ready(), ready('PROJ-8'), ready('PROJ-9')]);

  expect(await mac.cli.sends()).toEqual(['begin', 'end', 'begin', 'end', 'begin', 'end']);
});

it('carries on after a restart here while the VM was still coming up', async () => {
  const { vm, mac, start, ready, posted } = await world();
  const held = Promise.withResolvers<void>();

  vm.gate.held = held.promise;
  await start();

  const quitting = mac.quit();

  held.resolve();
  await quitting;
  expect(posted()).toEqual([]);
  expect(await mac.waiting()).toEqual([KEY]);

  await mac.comeBack();
  await ready();
  expect(posted()).toHaveLength(1);
});

it('starts a ticket once when Visor here quits before it hears that the VM took it', async () => {
  const { vm, mac, start, ready } = await world();
  const taken = Promise.withResolvers<void>();
  const lost = Promise.withResolvers<void>();

  vm.gate.answered = async (text) => {
    if (!text.includes('It forgets.')) return;

    taken.resolve();
    await lost.promise;

    throw new Error('The connection dropped.');
  };
  await start();
  await taken.promise;

  const { id } = await itemOf(vm.app, KEY);
  const quitting = mac.quit();

  delete vm.gate.answered;
  lost.resolve();
  await quitting;
  expect(await mac.waiting()).toEqual([KEY]);

  await mac.comeBack();
  await ready();
  await eventually(async () => (await mac.waiting()).length === 0);
  expect((await itemOf(vm.app, KEY)).id).toBe(id);
  expect((await itemOf(vm.app, KEY)).item?.results).toHaveLength(1);
  expect(await mac.grant(KEY)).toMatchObject({ mode: 'manual' });
});

it('goes on in the middle of a stage after the VM’s Visor restarts', async () => {
  const working = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  const { vm, start, ready } = await world(async (transcript) => {
    working.resolve();
    await held.promise;

    return researching(transcript);
  });

  await start();
  await working.promise;

  const restarting = vm.restart();

  held.resolve();
  await restarting;
  await ready();
  expect((await itemOf(vm.app, KEY)).item?.results).toHaveLength(1);
});

it('keeps a ticket that couldn’t start, to try again or take away', async () => {
  const { mac, start, ready, posted } = await world();

  await mac.cli.break();
  await start();
  await eventually(async () => (await mac.listed(KEY))?.starting?.error);
  expect(await mac.listed(KEY)).toMatchObject({
    status: 'blocked',
    blocker: 'The VM has no room.',
  });
  expect(posted()).toEqual([]);

  expect((await mac.post(KEY, 'remove', {})).ok).toBe(true);
  expect(await mac.listed(KEY)).toBeUndefined();
  expect((await mac.app.jira.boardKeys()).has(KEY)).toBe(false);

  await start();
  await eventually(async () => (await mac.listed(KEY))?.starting?.error);
  await mac.cli.mend();
  await mac.app.vmVisors.startAgain(KEY);
  await ready();

  expect((await mac.post(KEY, 'remove', {})).ok).toBe(true);
  expect(await mac.grant(KEY)).toBeUndefined();
  await start();
  await ready();
});

it('names stages as the owner’s workflow does, whatever the VM calls them', async () => {
  const { vm, mac, start, ready } = await world();

  const stages = MAC_FLOW.stages.map((stage) => ({
    ...stage,
    name: stage.id === 'implement' ? 'Research' : 'Look',
  }));

  await start();
  await ready();

  const { settings, revision } = await vm.app.settings.snapshot();

  await vm.app.settings.update({
    revision,
    settings: { ...settings, workflows: [{ ...MAC_FLOW, stages }] },
  });
  await vm.app.context.engine().link(KEY, { linkedTicket: { key: 'PROJ-1' } });
  await eventually(async () => (await mac.listed(KEY))?.linkedTicket);
  expect((await vm.app.conversations.snapshot(KEY)).ticket.stages).toContainEqual({
    id: 'implement',
    name: 'Research',
  });

  expect(await mac.listed(KEY)).toMatchObject({
    stage: 'implement',
    stages: [
      { id: 'research', name: 'Research' },
      { id: 'implement', name: 'Implement' },
    ],
  });

  const shown = await mac.app.vmVisors.forward(new Request(`http://visor/api/tickets/${KEY}`), KEY);

  expect(await shown.json()).toMatchObject({
    ticket: {
      stages: [
        { id: 'research', name: 'Research' },
        { id: 'implement', name: 'Implement' },
      ],
    },
  });
  await expect(mac.post(KEY, 'approve', { stage: 'deploy' })).rejects.toThrow(
    'Your workflow has no stage called deploy',
  );
  expect((await mac.grant(KEY))?.approved).toBeUndefined();
});

it('counts an approval whose answer got lost, and none that the VM refused', async () => {
  const { vm, mac, start, ready } = await world();

  await start();
  await ready();
  expect((await mac.post(KEY, 'approve', { stage: 'research' })).status).toBe(409);
  expect((await mac.grant(KEY))?.approved).toBeUndefined();

  vm.gate.answered = (text) => {
    if (text.includes('implement')) throw new Error('The connection dropped.');
  };
  await expect(mac.post(KEY, 'approve', { stage: 'implement' })).rejects.toThrow('dropped');
  expect((await mac.grant(KEY))?.approved).toBe('implement');
});

it('keeps the workflow a ticket started with, whoever asks for another', async () => {
  const refusals: string[] = [];

  const { vm, mac, start } = await world(({ messages }) => {
    const last = messages.findLast(({ role }) => role !== 'system');

    if (last?.toolName === 'choose_workflow') refusals.push(said(last));

    if (last?.toolName === 'tool_search') return call('choose_workflow', { workflow: 'default' });

    return last?.role === 'user' && !refusals.length
      ? call('tool_search', { query: 'choose_workflow' })
      : fauxAssistantMessage('Which one?');
  });

  process.env.VISOR_VM_FOLDER = vm.inside;

  try {
    await start();
    await eventually(() => refusals.length);
  } finally {
    delete process.env.VISOR_VM_FOLDER;
  }

  expect(refusals[0]).toContain('in a VM it stays the same');
  await eventually(async () => (await mac.listed(KEY))?.status === 'waiting');
  expect(await mac.grant(KEY)).toMatchObject({ workflow: MAC_FLOW.id });

  const send = { content: 'Use @workflow:default for this.', requestId: crypto.randomUUID() };

  await expect(mac.post(KEY, 'messages', send)).rejects.toThrow('keeps the workflow');
  expect(await mac.grant(KEY)).toMatchObject({ workflow: MAC_FLOW.id });
  expect((await itemOf(vm.app, KEY)).item?.workflow).toBe(MAC_FLOW.id);
});

const busyOnFeedback = async () => {
  const busy = Promise.withResolvers<void>();

  releases.push(busy.resolve);

  const { vm, mac, start } = await world(async (transcript) => {
    const last = transcript.messages.findLast(({ role }) => role !== 'system');

    if (said(last).includes('Checks failed')) await busy.promise;

    return fauxAssistantMessage('Done.');
  });

  await start();
  await eventually(async () => (await mac.listed(KEY))?.status === 'waiting');

  return {
    vm,
    mac,
    hold: async () => (await mac.grant(KEY))?.pushHold?.pull,
    holdInVm: async () => (await itemOf(vm.app, KEY)).item?.pushHold?.pull,
    feedback: (requestId: string) =>
      mac.app.vmVisors.tickets.handOff(KEY, 'Checks failed.', PULL, requestId),
    say: async (content: string) =>
      (await mac.post(KEY, 'messages', { content, requestId: crypto.randomUUID() })).json(),
    takeBack: async (text: string) => {
      const { pending } = await vm.app.conversations.snapshot(KEY);
      const id = pending.findLast((message) => message.text.includes(text))?.id;

      return (await mac.post(KEY, 'withdraw', { id })).ok;
    },
  };
};

it('holds the push for feedback until the owner replies, and again once the reply is withdrawn', async () => {
  const { vm, mac, hold, holdInVm, feedback, say, takeBack } = await busyOnFeedback();

  vm.stop();
  await eventually(() => !vm.state.running);

  expect(await feedback('fix-1')).toBe(true);
  expect(vm.state.running).toBe(true);
  expect(await hold()).toBe(PULL);
  expect(await holdInVm()).toBe(PULL);
  expect((await mac.listed(KEY))?.pushHold?.pull).toBe(PULL);

  expect(await say('Push it.')).toEqual({ ok: true });
  expect(await hold()).toBeUndefined();
  expect(await takeBack('Push it.')).toBe(true);
  expect(await hold()).toBe(PULL);

  await mac.post(KEY, 'messages', {
    content: '@agent:1 look again',
    readMentions: true,
    requestId: crypto.randomUUID(),
  });
  expect(await hold()).toBe(PULL);
});

it('holds the push again only when the reply that let it go is withdrawn', async () => {
  const { mac, hold, holdInVm, feedback, say, takeBack } = await busyOnFeedback();

  await feedback('fix-1');
  await say('Check the docs too.');
  await eventually(async () => (await mac.listed(KEY))?.status === 'running');
  expect(await feedback('fix-2')).toBe(true);
  expect(await hold()).toBe(PULL);

  await say('Push it.');
  expect(await takeBack('Check the docs')).toBe(true);
  expect(await hold()).toBeUndefined();
  expect(await holdInVm()).toBeUndefined();

  await say('Then look at the tests.');
  expect(await takeBack('look at the tests')).toBe(true);
  expect(await hold()).toBeUndefined();

  await say('And the types.');
  expect(await takeBack('Push it.')).toBe(true);
  expect(await hold()).toBe(PULL);
  expect(await holdInVm()).toBe(PULL);
  expect(await takeBack('And the types.')).toBe(true);
  expect(await hold()).toBe(PULL);
});

it('holds no push for feedback that the ticket didn’t take', async () => {
  const { vm, mac, start } = await world(() => fauxAssistantMessage('Done.'));

  await start();
  await eventually(async () => (await mac.listed(KEY))?.status === 'waiting');

  const engine = vm.app.context.engine();
  const refuses = spyOn(engine, 'handOff').mockResolvedValue(false);

  const { tickets } = mac.app.vmVisors;

  expect(await tickets.handOff(KEY, 'Checks failed.', PULL, 'fix-1')).toBe(false);
  expect(refuses).toHaveBeenCalledTimes(1);
  expect((await mac.grant(KEY))?.pushHold).toBeUndefined();
  refuses.mockRestore();
});

it('hands over only feedback on a pull request that the ticket published', async () => {
  const { vm, mac, start, ready } = await world();

  const pulls = async () =>
    (await mac.app.vmVisors.tickets.withPulls()).map(({ pullRequest }) => pullRequest?.url);

  await start();
  await ready();
  await vm.app.context.engine().link(KEY, {
    pullRequest: { number: 9, url: 'https://github.com/acme/other/pull/9' },
  });
  await eventually(async () => (await mac.listed(KEY))?.pullRequest);
  expect(await pulls()).toEqual([undefined]);

  await mac.publish(KEY, 'PROJ-7-cart', PULL);
  expect(await pulls()).toEqual([PULL]);
});

it('says in the ticket that a branch you changed too was left alone', async () => {
  const { folder, vm, mac, start, ready } = await world();
  const branch = 'PROJ-7-cart';

  await start();
  await ready();
  gitAt(folder, 'update-ref', `refs/remotes/vm/${branch}`, 'HEAD');

  const yours = gitAt(folder, 'commit-tree', '-p', 'HEAD', '-m', 'Mine', 'HEAD^{tree}');

  gitAt(folder, 'branch', branch, yours);
  await mac.app.vmVisors.tickets.movedOn(KEY);
  await mac.app.vmVisors.tickets.movedOn(KEY);

  const { ticket, messages } = await vm.app.conversations.snapshot(KEY);

  expect(messages.filter(({ agent }) => agent === 'Your branch')).toMatchObject([
    {
      text: expect.stringContaining(
        `Visor left yours alone. The VM’s commits are in vm/${branch}.`,
      ),
    },
  ]);
  expect(ticket.status).toBe('approval');
  expect(gitAt(folder, 'rev-parse', branch)).toBe(yours);
});

it('brings a ticket’s commits back once its VM connects again, when it couldn’t before', async () => {
  const { folder, vm, mac, start, ready } = await world();
  const branch = 'PROJ-7-cart';

  await start();
  await ready();
  await eventually(async () => !(await mac.grant(KEY))?.behind);
  gitAt(folder, 'remote', 'remove', 'vm');
  await mac.app.vmVisors.tickets.movedOn(KEY);
  expect(gitAt(folder, 'branch', '--list', branch)).toBe('');

  gitAt(folder, 'remote', 'add', 'vm', `devvm-vm:${folder}`);
  gitAt(folder, 'update-ref', `refs/remotes/vm/${branch}`, 'HEAD');
  vm.stop();
  vm.start();
  await eventually(async () => gitAt(folder, 'branch', '--list', branch));
  await eventually(async () => !(await mac.grant(KEY))?.behind);
});

it('removes a ticket only once its commits are back, and says where they are when you changed the branch', async () => {
  const { folder, mac, start, ready } = await world();
  const branch = 'PROJ-7-cart';
  const url = `http://127.0.0.1:3000/api/tickets/${KEY}/remove`;

  const remove = async () =>
    (await mac.app.vmVisors.forward(new Request(url, { method: 'POST' }), KEY))?.json();

  await start();
  await ready();
  gitAt(folder, 'remote', 'remove', 'vm');
  await expect(remove()).rejects.toThrow('The ticket stays');
  expect(await mac.listed(KEY)).toBeDefined();

  gitAt(folder, 'remote', 'add', 'vm', `devvm-vm:${folder}`);
  gitAt(folder, 'update-ref', `refs/remotes/vm/${branch}`, 'HEAD');
  gitAt(folder, 'branch', branch, gitAt(folder, 'commit-tree', '-m', 'Mine', 'HEAD^{tree}'));

  expect(await remove()).toEqual({
    ok: true,
    stayed: [expect.stringContaining(`The VM’s commits are in vm/${branch}.`)],
  });
  expect(await mac.listed(KEY)).toBeUndefined();
});

it('starts a local task in the VM, and deletes it there too', async () => {
  const { folder, vm, mac, ready } = await world();

  const task = await storeLocalTask(
    mac.app,
    { title: 'Fix the cart', body: 'It forgets.', repository: folder },
    mac.owner,
  );

  await mac.app.localTasks.startLocalTask(task.id, { revision: 0 }, mac.owner);
  await ready(task.id);
  expect((await itemOf(vm.app, task.id)).item).toMatchObject({ source: 'local' });
  expect((await itemOf(mac.app, task.id)).item).toBeUndefined();

  await mac.app.localTasks.deleteLocalTask(task.id, { revision: 1 });
  expect((await itemOf(vm.app, task.id)).id).toBeUndefined();
  expect(await mac.grant(task.id)).toBeUndefined();
  expect((await mac.app.dashboard()).localTasks).toEqual([]);
});

it('shows a todo as going, and then as waiting, while its work is in the VM', async () => {
  const { folder, vm, mac } = await world();
  const { todos } = mac.app;
  const held = Promise.withResolvers<void>();

  vm.gate.held = held.promise;

  const todo: Todo = await todos.createTodo(
    { title: 'Fix the cart', notes: '', project: folder },
    mac.owner,
  );

  const press = () =>
    todos.startTodo(
      todo.id,
      { revision: todo.revision, action: 'run' },
      { session: { owner: mac.owner }, authorized: async () => true },
      BACKGROUND_CONTEXT,
    );

  const { key, progress } = await press();

  expect(progress).toEqual({ state: 'in-progress', key });
  held.resolve();
  await eventually(async () => {
    const now = await todos.todoProgress(todo.id, mac.owner);

    return now.state === 'needs-you' && now.key === key;
  });
});

it('starts a todo’s chat where the start says', async () => {
  const { vm, mac } = await world();
  const { todos } = mac.app;

  const press = async (where: { vm?: string | null }) => {
    const todo = await todos.createTodo({ title: 'Look around', notes: '' }, mac.owner);

    const { key } = await todos.startTodo(
      todo.id,
      { revision: todo.revision, action: 'run', ...where },
      { session: { owner: mac.owner }, authorized: async () => true },
      BACKGROUND_CONTEXT,
    );

    return { key, progress: () => todos.todoProgress(todo.id, mac.owner) };
  };

  const here = await press({ vm: null });
  const there = await press({ vm: vm.folder });

  expect((await itemOf(mac.app, here.key)).item).toBeDefined();
  expect((await itemOf(mac.app, there.key)).item).toBeUndefined();
  await eventually(async () => (await itemOf(vm.app, there.key)).item);
  expect(await there.progress()).toMatchObject({ key: there.key });
});

it('says where a todo would run, as its ticket or its project does', async () => {
  const { folder, mac } = await world();
  const { todos, vmVisors } = mac.app;

  const placeOf = async (todo: { project?: string; ticket?: string }) => {
    const { id } = await todos.createTodo({ title: 'Look around', notes: '', ...todo }, mac.owner);

    return todos.todoRunsIn(id, mac.owner);
  };

  const inProject = await vmVisors.runsIn.read({ folder, mode: 'worktree' });

  expect(inProject.vm).toBe(folder);
  expect(await placeOf({ project: folder })).toEqual(inProject);
  expect(await placeOf({ ticket: KEY })).toEqual(inProject);
  expect(await placeOf({})).toEqual({ vm: null, choices: [] });
});
