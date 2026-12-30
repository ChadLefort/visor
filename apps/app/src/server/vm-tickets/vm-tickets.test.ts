import { afterEach, expect, it } from 'bun:test';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { eventually } from '@visor/testing/eventually.fixture';

import { gitAt } from '~/server/git/repo.fixture';
import {
  asOwner,
  closePeers,
  context,
  holdCheckouts,
  itemOf,
  MAC,
  MAC_FLOW,
  openMac,
  said,
} from '~/server/orchestration/peer-runs.fixture';
import type { Transcript } from '~/server/orchestration/peer-runs.fixture';
import { openVmVisor } from '~/server/vm-runs/vm-visor.fixture';
import type { ManagedCli } from '~/server/workspaces/managed-cli';

import { createTicketGrants } from './grants';

const KEY = 'PROJ-7';
const BRANCH = 'PROJ-7-cart';
const checkouts = holdCheckouts();

afterEach(async () => {
  delete process.env.VISOR_VM_FOLDER;
  delete process.env.VISOR_VM_COPY;
  await closePeers();
});

const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

const ticketAgent = ({ messages }: Transcript) => {
  const last = messages.findLast(({ role }) => role !== 'system');

  if (last?.toolName === 'prepare_workspace') return fauxAssistantMessage('Ready.');

  if (said(last).includes('## Stage: implement')) {
    return call('prepare_workspace', { branch: BRANCH, services: [] });
  }

  return last?.toolName === 'stage'
    ? fauxAssistantMessage('Researched.')
    : call('stage', {
        action: 'finish',
        stage: 'research',
        outcome: 'completed',
        summary: 'Small.',
      });
};

const unused = () => Promise.reject(new Error('No dev server runs here.'));

const managedCli = (): ManagedCli => ({
  services: async () => [],
  prepare: async ({ sourceRepo, root, name, branch }) => {
    const workspace = join(root, name);

    gitAt(sourceRepo, 'worktree', 'add', '-q', '-b', branch, workspace);

    return { workspace, branch, baseCommit: gitAt(workspace, 'rev-parse', 'HEAD') };
  },
  start: async () => ({ services: [] }),
  status: async () => ({ running: false, services: [], phone: [] }),
  phone: unused,
  stop: async () => ({ stopped: 0 }),
  remove: unused,
});

const post = (address: string, path: string, body: object) =>
  asOwner(address, path, { method: 'POST', body: JSON.stringify(body) });

const world = async () => {
  const { mac: folder } = await checkouts();
  const vm = await openVmVisor(folder, { agent: ticketAgent, managedCli });
  const mac = await openMac(folder, {}, { vmVisors: vm.outside, timings: { vmRetryMs: 20 } });

  const grants = createTicketGrants({
    harness: () => mac.harness,
    root: () => mac.root,
    context,
  });

  const start = (change = {}) =>
    post(vm.address, '/vm/tickets', {
      key: KEY,
      project: vm.inside,
      summary: 'Fix the cart',
      description: 'It forgets.',
      mode: 'manual',
      workflow: MAC_FLOW.id,
      ...change,
    });

  await post(vm.address, '/projects', { paths: [vm.inside] });

  return { vm, mac, grants, folder, start };
};

const asksIn = ({ vm }: Awaited<ReturnType<typeof world>>) => {
  const asks = vm.app.chats.forHost?.asks;

  if (!asks) throw new Error('The VM’s Visor has no asks.');

  return () =>
    asks
      .ticket('publish', {
        key: KEY,
        repository: 'github.com/acme/site',
        branch: BRANCH,
        commit: 'a'.repeat(40),
        title: 'The cart remembers',
        body: '',
      })
      .then(
        () => 'published',
        (error: unknown) => (error instanceof Error ? error.message : ''),
      );
};

it('runs a ticket in the VM’s own engine, in a worktree inside its copy', async () => {
  const open = await world();
  const { vm, mac, grants, folder, start } = open;
  const publish = asksIn(open);

  expect((await start({ project: '/work/unknown' })).ok).toBe(false);
  expect((await start()).status).toBe(201);
  expect((await start()).status).toBe(201);
  expect((await itemOf(mac, KEY)).item).toBeUndefined();

  await mac.vmVisors.passing.reach(folder, true);
  expect(await publish()).toBe('That isn’t a ticket the owner started in this VM.');

  await grants.give(KEY, {
    vm: folder,
    project: folder,
    repository: 'github.com/acme/site',
    workflow: MAC_FLOW.id,
    mode: 'manual',
    branches: [],
  });

  await eventually(async () => (await itemOf(vm.app, KEY)).item?.status === 'approval');
  await eventually(async () => (await mac.vmVisors.chatInVm(KEY))?.status === 'approval');
  expect(await publish()).toContain('waits for the owner to approve Implement');

  expect((await post(MAC, `/tickets/${KEY}/approve`, { stage: 'research' })).ok).toBe(false);
  expect((await grants.all())[KEY]?.approved).toBeUndefined();

  Object.assign(process.env, { VISOR_VM_FOLDER: vm.inside, VISOR_VM_COPY: '1' });

  expect((await post(MAC, `/tickets/${KEY}/approve`, { stage: 'implement' })).status).toBe(200);
  expect((await grants.all())[KEY]?.approved).toBe('implement');

  const workspace = join(vm.inside, '.worktrees', BRANCH);

  await eventually(async () => (await itemOf(vm.app, KEY)).item?.workspace === workspace);
  expect(gitAt(workspace, 'branch', '--show-current')).toBe(BRANCH);
  expect((await itemOf(vm.app, KEY)).item).toMatchObject({
    source: 'jira',
    kind: 'coding',
    workspaceRuntime: 'host',
    branch: BRANCH,
  });

  expect(await publish()).toContain('has no Git remote for its VM');

  const remove = () => post(vm.address, `/tickets/${KEY}/remove`, {});

  await Bun.write(join(workspace, 'new.ts'), '1');
  expect(await (await remove()).text()).toContain('1 changed file isn’t');
  expect((await itemOf(vm.app, KEY)).item).toBeDefined();
  await Bun.file(join(workspace, 'new.ts')).delete();
  expect((await remove()).status).toBe(200);
  expect(gitAt(vm.inside, 'worktree', 'list')).not.toContain(BRANCH);
  expect(gitAt(vm.inside, 'branch', '--list', BRANCH)).toContain(BRANCH);

  await grants.forget([KEY]);
  expect(await publish()).toBe('That isn’t a ticket the owner started in this VM.');
});

it('counts Manual before the VM hears it, and Auto only once the VM took it', async () => {
  const { vm, mac, grants, folder, start } = await world();
  const mode = async () => (await grants.all())[KEY]?.mode;
  const choose = (mode: string) => post(MAC, `/tickets/${KEY}/mode`, { mode });

  await start({ mode: 'auto' });
  await mac.vmVisors.passing.reach(folder, true);
  await eventually(async () => (await mac.vmVisors.chatInVm(KEY)) !== undefined);
  await grants.give(KEY, { vm: folder, project: folder, mode: 'auto', branches: [] });

  vm.stop();
  vm.state.broken = 'The VM is broken.';

  expect((await choose('manual')).ok).toBe(false);
  expect(await mode()).toBe('manual');
  expect((await choose('auto')).ok).toBe(false);
  expect(await mode()).toBe('manual');

  vm.state.broken = '';

  expect((await choose('auto')).ok).toBe(true);
  expect(await mode()).toBe('auto');
});

it('reads the checks of a pull request it opened, and asks the VM about any other', async () => {
  const { vm, mac, grants, folder, start } = await world();
  const checks = `/tickets/${KEY}/ci`;
  const passedOn = () => vm.sent.filter(({ path }) => path.startsWith(`/api${checks}`)).length;

  await start();
  await mac.vmVisors.passing.reach(folder, true);
  await eventually(async () => (await mac.vmVisors.chatInVm(KEY)) !== undefined);
  await asOwner(MAC, checks);
  expect(passedOn()).toBe(1);

  await grants.give(KEY, { vm: folder, project: folder, mode: 'auto', branches: [] });
  await asOwner(MAC, checks);
  expect(passedOn()).toBe(2);

  await grants.change(KEY, (grant) => {
    grant.branches.push({
      name: BRANCH,
      tip: 'a'.repeat(40),
      pull: 'https://github.com/acme/site/pull/7',
    });
  });
  await asOwner(MAC, checks);
  await asOwner(MAC, `${checks}/runs/1/jobs`);
  expect(passedOn()).toBe(2);

  const links = `/tickets/${KEY}/links`;
  const linked = () => vm.sent.filter(({ path }) => path === `/api${links}`).length;

  await asOwner(MAC, links);
  expect(linked()).toBe(0);
  await post(MAC, links, { linkedTickets: [{ key: 'PROJ-9' }] });
  expect(linked()).toBe(1);
});

it('counts a ticket in a VM as started, and forgets its grant with it', async () => {
  const { mac, grants, folder, start } = await world();

  await start();
  await mac.vmVisors.passing.reach(folder, true);
  await eventually(async () => (await mac.vmVisors.chatInVm(KEY))?.status === 'approval');
  expect((await mac.jira.boardKeys()).has(KEY)).toBe(false);

  await grants.give(KEY, { vm: folder, project: folder, mode: 'manual', branches: [] });
  expect((await mac.jira.boardKeys()).has(KEY)).toBe(true);

  expect((await post(MAC, `/tickets/${KEY}/remove`, {})).status).toBe(200);
  expect(await grants.all()).toEqual({});
});
