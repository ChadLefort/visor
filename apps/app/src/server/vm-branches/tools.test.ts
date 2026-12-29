import { afterEach, expect, it } from 'bun:test';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { getCurrentSystemPrompt, getCurrentTools } from '@earendil-works/pi-ai/utils/transcript';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { eventually } from '@visor/testing/eventually.fixture';

import { gitAt } from '~/server/git/repo.fixture';
import {
  asOwner,
  closePeers,
  holdCheckouts,
  itemOf,
  MAC_FLOW,
  said,
} from '~/server/orchestration/peer-runs.fixture';
import type { Transcript } from '~/server/orchestration/peer-runs.fixture';
import { openVmVisor } from '~/server/vm-runs/vm-visor.fixture';
import type { ManagedCli } from '~/server/workspaces/managed-cli';

const KEY = 'PROJ-7';
const BRANCH = 'PROJ-7-cart';
const PULL = 'https://github.com/acme/site/pull/7';
const checkouts = holdCheckouts();
const { GH_TOKEN } = process.env;

afterEach(async () => {
  if (GH_TOKEN === undefined) delete process.env.GH_TOKEN;
  else process.env.GH_TOKEN = GH_TOKEN;

  delete process.env.VISOR_VM_COPY;
  await closePeers();
});

const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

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

const world = async (login = false) => {
  if (login) process.env.GH_TOKEN = 'placeholder';
  else delete process.env.GH_TOKEN;

  const { mac: folder } = await checkouts();
  const answers: string[] = [];
  const seen: { prompt?: string; tools?: string[] } = {};

  const steps = [
    call(TOOL_NAMES.tool_search, { query: 'pull_request' }),
    call(TOOL_NAMES.tool_search, { query: 'jira' }),
    call('pull_request', { action: 'publish', title: 'Too early' }),
    call('jira', { action: 'move', to: 'In Review' }),
    call('ask', { question: 'Comment?', command: `Comment on ${KEY}: Done.` }),
    call('stage', { action: 'finish', stage: 'research', outcome: 'completed', summary: 'Small.' }),
    call('prepare_workspace', { branch: BRANCH, services: [] }),
    call('pull_request', { action: 'publish', title: 'The cart remembers', body: 'It forgot.' }),
    call('pull_request', { action: 'read' }),
    call('pull_request', { action: 'log', run: '11', job: '22' }),
    call('jira', { action: 'move', to: 'In Review' }),
    call('pull_request', { action: 'publish', title: 'It remembers' }),
  ];

  const agent = ({ messages }: Transcript) => {
    const last = messages.findLast(({ role }) => role !== 'system');

    if (last?.toolName) answers.push(said(last));

    seen.prompt = getCurrentSystemPrompt(messages);
    seen.tools = getCurrentTools(messages).map(({ name }) => name);

    return steps[answers.length] ?? fauxAssistantMessage('Done.');
  };

  process.env.VISOR_VM_COPY = '1';

  const vm = await openVmVisor(folder, { agent, managedCli });

  const post = (path: string, body: object) =>
    asOwner(vm.address, path, { method: 'POST', body: JSON.stringify(body) });

  await post('/projects', { paths: [vm.inside] });
  await post('/vm/tickets', {
    key: KEY,
    project: vm.inside,
    summary: 'Fix the cart',
    description: 'It forgets.',
    mode: 'auto',
    workflow: MAC_FLOW.id,
  });

  const asks = vm.app.chats.forHost?.asks;

  if (!asks) throw new Error('The VM’s Visor has no asks.');

  const asked: object[] = [];

  const replies: Record<string, object> = {
    publish: { pull: PULL, commit: 'a'.repeat(40) },
    pull: { state: 'open', head: 'a'.repeat(40), checks: [], reviews: [] },
    log: { log: 'It broke.' },
    move: { status: 'In Review' },
  };

  asks.watch(() => {
    for (const ask of asks.open()) {
      if (ask.kind !== 'ticket' || asked.includes(ask.body)) continue;

      asked.push(ask.body);
      asks.answer(ask.id, { answer: { ...replies[ask.body.action] } });
    }
  });

  return { vm, answers, asked, seen, steps: steps.length };
};

it('publishes, reads and moves its ticket through the owner’s Visor, once a stage may change files', async () => {
  const { vm, answers, asked, seen, steps } = await world();

  await eventually(async () => answers.length === steps);

  const { item } = await itemOf(vm.app, KEY);

  const published = {
    action: 'publish',
    key: KEY,
    repository: 'github.com/acme/site',
    branch: BRANCH,
    commit: gitAt(item?.workspace ?? '', 'rev-parse', 'HEAD'),
  };

  expect(answers[2]).toContain('read-only');
  expect(answers[3]).toContain('Jira changes wait for');
  expect(answers[4]).toContain('makes no Jira changes for an agent in a VM');
  expect(answers[7]).toContain(`is up in ${PULL}`);
  expect(answers[9]).toContain('It broke.');
  expect(answers[10]).toBe(`${KEY} is now In Review.`);
  expect(asked).toEqual([
    { ...published, title: 'The cart remembers', body: 'It forgot.' },
    { action: 'pull', key: KEY, pull: PULL },
    { action: 'log', key: KEY, pull: PULL, run: 11, job: 22 },
    { action: 'move', key: KEY, issue: KEY, to: 'In Review' },
    { ...published, title: 'It remembers' },
  ]);
  expect(item?.pullRequest).toEqual({ number: 7, url: PULL });
  expect(seen.prompt).toContain('There is no GitHub login here');
  expect(seen.prompt).toContain('load `jira`');
});

it('offers no pull request tool when the VM has a GitHub login', async () => {
  const { answers, seen, steps } = await world(true);

  await eventually(async () => answers.length === steps);
  expect(answers[0]).toContain('Not loaded: pull_request');
  expect(seen.tools).toContain('jira');
  expect(seen.tools).not.toContain('pull_request');
  expect(seen.prompt).not.toContain('There is no GitHub login here');
  expect(seen.prompt).toContain('only if the owner gave the VM a login');
});
