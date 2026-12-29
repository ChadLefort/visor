import { afterEach, expect, test } from 'bun:test';
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';
import { InstructionsChangeSchema } from '@visor/shared/agents/instructions';

import { createInstructions, createInstructionsExtension } from './instructions';
import type { Instructions } from './instructions';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const directory = async () => {
  const path = await mkdtemp(join(tmpdir(), 'visor-instructions-'));

  directories.push(path);

  return path;
};

const render = async (
  instructions: Instructions,
  extension = createInstructionsExtension(instructions),
) => {
  const [section] = extension.sections ?? [];

  return section?.render({} as PromptInput, BACKGROUND_CONTEXT);
};

test('a missing file reads as missing, adds nothing to prompts, and a save creates it', async () => {
  const profile = await directory();
  const path = join(profile, 'AGENTS.md');
  const instructions = createInstructions(profile);

  expect(await instructions.read('AGENTS.md')).toMatchObject({
    name: 'AGENTS.md',
    path,
    state: 'missing',
    writable: true,
    text: '',
  });
  expect(await render(instructions)).toBeUndefined();

  expect(await instructions.save('AGENTS.md', 'Use Bun.\n')).toMatchObject({
    state: 'ready',
    text: 'Use Bun.\n',
  });
  expect(await readFile(path, 'utf8')).toBe('Use Bun.\n');
  expect(await render(instructions)).toContain('\n\nUse Bun.');
});

test('saving through a link writes its target and leaves the link in place', async () => {
  const profile = await directory();
  const dotfiles = await directory();
  const path = join(profile, 'AGENTS.md');
  const target = join(dotfiles, 'AGENTS.md');

  await writeFile(target, 'Old rules.\n', { mode: 0o644 });
  await symlink(target, path);

  const instructions = createInstructions(profile);

  expect(await instructions.read('AGENTS.md')).toMatchObject({
    target,
    state: 'ready',
    text: 'Old rules.\n',
  });

  await instructions.save('AGENTS.md', 'New rules.\n');

  expect((await lstat(path)).isSymbolicLink()).toBe(true);
  expect(await readFile(target, 'utf8')).toBe('New rules.\n');
  expect((await lstat(target)).mode & 0o777).toBe(0o644);
});

test('a link to a file not made yet creates the file where it points', async () => {
  const profile = await directory();
  const dotfiles = await directory();
  const path = join(profile, 'AGENTS.md');
  const target = join(dotfiles, 'AGENTS.md');

  await symlink(target, path);

  const instructions = createInstructions(profile);

  expect(await instructions.read('AGENTS.md')).toMatchObject({
    target,
    state: 'missing',
    writable: true,
  });

  await instructions.save('AGENTS.md', 'Fresh.');

  expect((await lstat(path)).isSymbolicLink()).toBe(true);
  expect(await readFile(target, 'utf8')).toBe('Fresh.');
});

test('a file Visor cannot write reads as such, and saving it fails plainly', async () => {
  const profile = await directory();
  const path = join(profile, 'AGENTS.md');

  await writeFile(path, 'Locked.\n');
  await chmod(path, 0o444);

  const instructions = createInstructions(profile);

  expect(await instructions.read('AGENTS.md')).toMatchObject({ state: 'ready', writable: false });
  await expect(instructions.save('AGENTS.md', 'Changed.')).rejects.toThrow(
    `Couldn't save ${path}: Visor doesn't have permission to write it.`,
  );
  expect(await readFile(path, 'utf8')).toBe('Locked.\n');
});

test('a directory where the file should be reads as unreadable and adds nothing', async () => {
  const profile = await directory();
  const path = join(profile, 'AGENTS.md');

  await mkdir(path);

  const instructions = createInstructions(profile);

  expect(await instructions.read('AGENTS.md')).toMatchObject({ state: 'unreadable', text: '' });
  expect(await render(instructions)).toBeUndefined();
});

test('a change names the file and is text within the limit', () => {
  expect(InstructionsChangeSchema.parse({ name: 'AGENTS.md', text: '' })).toEqual({
    name: 'AGENTS.md',
    text: '',
  });
  expect(InstructionsChangeSchema.safeParse({ name: 'APPEND_SYSTEM.md', text: 'x' }).success).toBe(
    false,
  );
  expect(
    InstructionsChangeSchema.safeParse({ name: 'AGENTS.md', text: 'x'.repeat(60_001) }).success,
  ).toBe(false);
  expect(InstructionsChangeSchema.safeParse({ name: 'SYSTEM.md', text: 'x' }).success).toBe(false);
  expect(
    InstructionsChangeSchema.safeParse({ name: 'AGENTS.md', text: 'x', extra: true }).success,
  ).toBe(false);
});
