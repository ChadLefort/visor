import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as z from 'zod/mini';

import { createGithubPanel } from '~/server/github/panel';

import {
  createBoardPreview,
  OPEN_TICKET_FILES,
  OPEN_TICKET_PULL,
  openTicketWork,
} from './open-ticket';
import { createDemoGh } from './pulls/gh';
import { createDemoRepository } from './workspace';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});

const EditSchema = z.object({
  path: z.string(),
  edits: z.array(z.object({ oldText: z.string(), newText: z.string() })),
});

const doneIn = async (repository: string) => {
  const { steps, followUp } = openTicketWork('http://127.0.0.1:9', new Map());

  for (const { call } of [...steps.implement, ...followUp.steps]) {
    const { name, arguments: args } = call();

    if (name === 'edit') {
      const { path, edits } = EditSchema.parse(args);
      const file = Bun.file(join(repository, path));
      let text = await file.text();

      for (const { oldText, newText } of edits) {
        expect(text).toContain(oldText);
        text = text.replace(oldText, () => newText);
      }

      await file.write(text);
    }
  }
};

const openRepository = async () => {
  const repository = await mkdtemp(join(tmpdir(), 'visor-demo-ticket-'));

  cleanups.push(() => rm(repository, { recursive: true, force: true }));
  await createDemoRepository(repository, { files: OPEN_TICKET_FILES });

  const preview = createBoardPreview(repository);

  cleanups.push(preview.stop);

  return { repository, preview };
};

it('draws the board from the code the ticket changes', async () => {
  const { repository, preview } = await openRepository();
  const page = async () => (await preview.page()).text();

  const before = await page();

  expect(before).toContain('style="min-width:');

  await doneIn(repository);

  const after = await page();

  expect(after).not.toContain('style="min-width:');
  expect(after).toContain('style="grid-column: 1 / -1"');
});

it('shows chamber 09 red while its cake is missing', async () => {
  const { preview } = await openRepository();
  const page = async () => (await preview.page()).text();

  preview.missCake();

  expect(await page()).toContain('Cake missing');
  expect(await page()).toContain('chamber-missing"');

  preview.deliverCake();

  const after = await page();

  expect(after).not.toContain('missing"');
  expect(after).toContain('Cake delivered');
});

it.each([
  ['before the ticket', false],
  ['after it', true],
])('has a board whose tests pass %s', async (_when, changed) => {
  const { repository } = await openRepository();

  if (changed) await doneIn(repository);

  const tests = Bun.spawn([process.execPath, 'test'], {
    cwd: repository,
    stdout: 'ignore',
    stderr: 'pipe',
  });

  const output = await new Response(tests.stderr).text();

  expect(await tests.exited, output).toBe(0);
});

it('opens a pull request that shows the component first and counts its lines right', async () => {
  const { repository, preview } = await openRepository();

  await doneIn(repository);

  const patch = await preview.patch();
  const changed = [...patch.matchAll(/^\+\+\+ b\/(.*)$/gm)].map(([, path]) => path);

  expect(changed).toEqual(['src/board.ts', 'styles/site.css']);

  const lines = patch.split('\n');

  const { pull, threads } = await createGithubPanel(createDemoGh()).readPull({
    repository: 'aperture/test-chambers',
    number: OPEN_TICKET_PULL,
  });

  expect(pull.additions).toBe(lines.filter((line) => /^\+(?!\+\+ )/.test(line)).length);
  expect(pull.deletions).toBe(lines.filter((line) => /^-(?!-- )/.test(line)).length);

  const board = await Bun.file(join(repository, 'src/board.ts')).text();

  expect(board.split('\n')[(threads[0]?.line ?? 0) - 1]).toContain('toSorted(boardOrder)');
});
