import { afterEach, expect, test } from 'bun:test';
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';

import {
  createAppendSystemExtension,
  createInstructions,
  createInstructionsExtension,
  type Instructions,
  parseInstructionsChange,
} from './instructions';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const folder = async () => {
  const path = await mkdtemp(join(tmpdir(), 'visor-instructions-'));

  folders.push(path);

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
  const profile = await folder();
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
  const profile = await folder();
  const dotfiles = await folder();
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
  const profile = await folder();
  const dotfiles = await folder();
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
  const profile = await folder();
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

test('a folder where the file should be reads as unreadable and adds nothing', async () => {
  const profile = await folder();
  const path = join(profile, 'AGENTS.md');

  await mkdir(path);

  const instructions = createInstructions(profile);

  expect(await instructions.read('AGENTS.md')).toMatchObject({ state: 'unreadable', text: '' });
  expect(await render(instructions)).toBeUndefined();
});

test('APPEND_SYSTEM.md saves through its link and goes into prompts as written', async () => {
  const profile = await folder();
  const terminal = await folder();
  const path = join(profile, 'APPEND_SYSTEM.md');
  const target = join(terminal, 'APPEND_SYSTEM.md');

  await symlink(target, path);

  const instructions = createInstructions(profile);
  const append = createAppendSystemExtension(instructions);

  expect(await render(instructions, append)).toBeUndefined();

  await instructions.save('APPEND_SYSTEM.md', 'Sign off with a pun.\n');

  expect((await lstat(path)).isSymbolicLink()).toBe(true);
  expect(await readFile(target, 'utf8')).toBe('Sign off with a pun.\n');
  expect(await render(instructions, append)).toBe('Sign off with a pun.');
  expect(await instructions.readAll()).toMatchObject([
    { name: 'AGENTS.md', state: 'missing' },
    { name: 'APPEND_SYSTEM.md', path, target, state: 'ready', text: 'Sign off with a pun.\n' },
  ]);
});

test('a change names one of the files and is text within the limit', () => {
  expect(parseInstructionsChange({ name: 'APPEND_SYSTEM.md', text: '' })).toEqual({
    name: 'APPEND_SYSTEM.md',
    text: '',
  });
  expect(() => parseInstructionsChange({ name: 'AGENTS.md', text: 'x'.repeat(60_001) })).toThrow(
    'up to 60,000',
  );
  expect(() => parseInstructionsChange({ name: 'SYSTEM.md', text: 'x' })).toThrow();
  expect(() => parseInstructionsChange({ name: 'AGENTS.md', text: 'x', extra: true })).toThrow();
});
