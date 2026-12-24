import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  LINK_NOW_PATH,
  LINK_RUN_BUNDLE_PATH,
  LINK_RUN_PATH,
  LinkedItemsSchema,
} from '@visor/shared/link/link';
import { eventually } from '@visor/testing/eventually.fixture';

import { repositoryIdentity } from '~/server/git/repository-identity';
import { LinkedRunReplySchema } from '~/server/orchestration/linked-runs';

import { answerAsMachines } from '../linked';
import { OPEN_TICKET_FILES } from '../open-ticket';
import { resultsIn, textOf } from '../replies/replies';
import type { Message } from '../replies/replies';
import { createDemoRepository, git } from '../workspace';
import { createPartMachines } from './machines';
import { FIX_PART, MACHINE_PARTS, OVEN_FILES } from './parts';
import { splitPartsStory } from './split-parts-story';

let root = '';
let repository = '';

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'split-parts-')));
  repository = join(root, 'test-chambers');
  await createDemoRepository(repository, { files: { ...OPEN_TICKET_FILES, ...OVEN_FILES } });
});

afterAll(() => rm(root, { recursive: true, force: true }));

test('each machine says when its part is done, and sends its branch back', async () => {
  const told: string[] = [];
  const work = await createPartMachines(repository, root, (instance) => told.push(instance), 0);
  const demoFetch = answerAsMachines('http://127.0.0.1:1', { work });

  const ask = (instance: string, path: string, body: object) =>
    demoFetch(`${instance}${path}`, { method: 'POST', body: JSON.stringify(body) });

  for (const { instance, title, brief, files } of MACHINE_PARTS) {
    const run = { origin: 'chat-1', run: 'part-1' };

    const start = { ...run, action: 'start', summary: 'Split', path: '/chat/chat-1', title, brief };

    const lookAt = async (body: object) => {
      const response = await ask(instance, LINK_RUN_PATH, body);
      const reply = LinkedRunReplySchema.parse(await response.json());

      if ('refused' in reply) throw new Error(reply.refused);

      return reply;
    };

    const standing = async (key: string) => {
      const now = await (await ask(instance, LINK_NOW_PATH, {})).json();

      return LinkedItemsSchema.parse(now).standings?.[key];
    };

    const { key } = await lookAt({ ...start, stem: 'split' });

    expect(await standing(key)).toStartWith('running:');

    await eventually(() =>
      told.filter((each) => each === instance).length > 1 ? true : undefined,
    );

    expect(await standing(key)).toStartWith('completed:');

    const { look } = await lookAt({ ...run, action: 'look' });

    if (look?.state !== 'handed-back') throw new Error('The part was not handed back.');

    const bundle = await ask(instance, LINK_RUN_BUNDLE_PATH, {
      ...run,
      repository: await repositoryIdentity(repository),
    });

    const file = join(root, 'part.bundle');

    await writeFile(file, new Uint8Array(await bundle.arrayBuffer()));
    await git(repository, 'fetch', '--quiet', file, `refs/heads/${look.branch}`);

    expect(await git(repository, 'rev-parse', 'FETCH_HEAD')).toBe(look.head ?? '');

    const changed = await git(repository, 'diff', '--name-only', 'main', 'FETCH_HEAD');

    expect(changed.split('\n').toSorted()).toEqual(Object.keys(files).toSorted());
  }
});

const user = (content: string): Message => ({ role: 'user', content, timestamp: 0 });

const result = (toolName: string): Message => ({
  role: 'toolResult',
  toolCallId: toolName,
  toolName,
  content: [],
  isError: false,
  timestamp: 0,
});

const answer = (...messages: Message[]) => {
  const owner = messages.filter(({ role }) => role === 'user').map(textOf);
  const story = splitPartsStory('/home/development/test-chambers');

  return JSON.stringify(story.reply({ owner, messages, results: resultsIn(messages) })?.content);
};

const ASKED = user('Split this: the e2e tests on mac-mini, a load test on devbox, the fix here.');

test('proposes a part for each machine and one here, and closes once all are back', () => {
  const proposal = answer(ASKED, result('read'), result('tool_search'));

  for (const { title } of [...MACHINE_PARTS, FIX_PART]) expect(proposal).toContain(title);

  expect(answer(ASKED, user('The owner started "E2E", each a run.'))).toContain('working');
  expect(answer(ASKED, user('The run handed back. No run is still working.'))).toContain(
    'All three are back',
  );
});

test('leaves every other chat to the rest of the script', () => {
  expect(answer(user('Draft a short changelog entry.'))).toBeUndefined();
});
