import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { COMMIT_MESSAGE_SYSTEM_PROMPT, generateCommitMessage } from './commit-message';
import { commitIn, gitAt, makeRepo, removeRepos, setGitIdentity, writeIn } from './repo.fixture';
import { gitIn } from './run';

setGitIdentity();

afterEach(removeRepos);

it('refuses to generate a commit message when nothing is staged', async () => {
  const { path } = await makeRepo();
  let called = false;

  await expect(
    generateCommitMessage(gitIn(path), async () => {
      called = true;

      return 'Unused';
    }),
  ).rejects.toMatchObject({
    code: 'invalid-request',
    message: 'Stage at least one change before generating a commit message.',
  });

  expect(called).toBe(false);
});

it('sends branch, recent commit style, stat and staged patch, and forwards model choice', async () => {
  const { path } = await makeRepo();

  gitAt(path, 'switch', '-q', '-c', 'feat/commit-box');
  await commitIn(path, 'feat: add banner', { 'banner.ts': 'export const a = 1;\n' });
  await commitIn(path, 'fix: trim spaces', { 'banner.ts': 'export const a = 2;\n' });
  await writeIn(path, 'banner.ts', 'export const a = 3;\n');
  gitAt(path, 'add', 'banner.ts');

  const seen: {
    systemPrompt: string;
    prompt: string;
    model?: { provider: string; modelId: string };
  }[] = [];

  const result = await generateCommitMessage(
    gitIn(path),
    async (input) => {
      seen.push(input);

      return 'feat: bump banner counter';
    },
    { provider: 'anthropic', modelId: 'claude-haiku-5-5' },
  );

  expect(result).toEqual({ message: 'feat: bump banner counter', truncated: false });
  expect(seen).toHaveLength(1);
  expect(seen[0]?.systemPrompt).toBe(COMMIT_MESSAGE_SYSTEM_PROMPT);
  expect(seen[0]?.model).toEqual({ provider: 'anthropic', modelId: 'claude-haiku-5-5' });
  expect(seen[0]?.prompt).toContain('Branch: feat/commit-box');
  expect(seen[0]?.prompt).toContain('- fix: trim spaces');
  expect(seen[0]?.prompt).toContain('- feat: add banner');
  expect(seen[0]?.prompt).toContain('banner.ts');
  expect(seen[0]?.prompt).toContain('+export const a = 3;');
});

it('generates a commit message on an unborn branch with no prior commits', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-git-unborn-')));
  const path = join(root, 'repo');

  await mkdir(path);
  gitAt(path, 'init', '-q', '-b', 'main');
  await writeIn(path, 'index.ts', 'export const ready = true;\n');
  gitAt(path, 'add', 'index.ts');

  try {
    let captured = '';

    const result = await generateCommitMessage(gitIn(path), async ({ prompt }) => {
      captured = prompt;

      return 'Initial commit';
    });

    expect(result).toEqual({ message: 'Initial commit', truncated: false });
    expect(captured).not.toContain('Recent commit subjects:');
    expect(captured).toContain('+export const ready = true;');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('truncates large staged diffs and marks the result truncated', async () => {
  const { path } = await makeRepo();

  const large = Array.from({ length: 1200 }, (_, index) => `line-${index} ${'x'.repeat(30)}`).join(
    '\n',
  );

  await writeIn(path, 'big.txt', `${large}\n`);
  gitAt(path, 'add', 'big.txt');

  let promptLength = 0;

  const result = await generateCommitMessage(gitIn(path), async ({ prompt }) => {
    promptLength = prompt.length;

    return 'Add generated fixture data';
  });

  expect(result).toEqual({ message: 'Add generated fixture data', truncated: true });
  expect(promptLength).toBeLessThan(26_000);
});

it('strips markdown fences and surrounding quotes from model output', async () => {
  const { path } = await makeRepo();

  await writeIn(path, 'a.txt', 'hello\n');
  gitAt(path, 'add', 'a.txt');

  const cleaned = async (raw: string) =>
    (await generateCommitMessage(gitIn(path), async () => raw)).message;

  expect(await cleaned('```\nfeat: add button\n\nAdds commit button.\n```')).toBe(
    'feat: add button\n\nAdds commit button.',
  );
  expect(await cleaned('"Fix login redirect"')).toBe('Fix login redirect');
  expect(await cleaned("'Fix login redirect'")).toBe('Fix login redirect');
  expect(await cleaned('```text\r\nRefactor parser\r\n```')).toBe('Refactor parser');
});

it('aborts when the signal is cancelled', async () => {
  const { path } = await makeRepo();

  await writeIn(path, 'a.txt', 'hello\n');
  gitAt(path, 'add', 'a.txt');

  const controller = new AbortController();

  controller.abort();

  let called = false;

  await expect(
    generateCommitMessage(
      gitIn(path),
      async () => {
        called = true;

        return 'Never called';
      },
      {},
      controller.signal,
    ),
  ).rejects.toMatchObject({ name: 'AbortError' });

  expect(called).toBe(false);
});
