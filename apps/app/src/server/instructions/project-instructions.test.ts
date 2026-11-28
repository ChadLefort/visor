import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';

import { ItemDoc } from '~/server/workflow/documents';

import {
  createFolderInstructionsNote,
  createProjectInstructionsExtension,
  folderInstructionFiles,
  projectInstructionFiles,
  ProjectInstructionsDoc,
  projectRootOf,
} from './project-instructions';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const write = async (path: string, text: string) => {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, text);
};

// A home with a profile, a repository and its worktree beside it, and a plain folder.
const fixture = async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-project-instructions-')));
  const profile = join(home, '.config', 'visor');
  const repo = join(home, 'dev', 'site');
  const worktree = join(home, 'dev', 'site.worktrees', 'fix');

  folders.push(home);
  await mkdir(join(repo, '.git'), { recursive: true });
  await write(join(worktree, '.git'), 'gitdir: elsewhere\n');
  await mkdir(profile, { recursive: true });

  const places = { home, profile };

  return { home, profile, repo, worktree, places };
};

test('a project is the nearest repository, a worktree included, and never home or the profile', async () => {
  const f = await fixture();

  await mkdir(join(f.repo, 'packages', 'ui'), { recursive: true });
  await mkdir(join(f.home, 'notes'));
  await mkdir(join(f.profile, 'chats', 'one'), { recursive: true });
  // A home kept in Git is still not a project.
  await mkdir(join(f.home, '.git'));

  expect(await projectRootOf(join(f.repo, 'packages', 'ui'), f.places)).toBe(f.repo);
  expect(await projectRootOf(f.worktree, f.places)).toBe(f.worktree);
  expect(await projectRootOf(join(f.home, 'notes'), f.places)).toBe(join(f.home, 'notes'));
  expect(await projectRootOf(f.home, f.places)).toBeUndefined();
  expect(await projectRootOf(join(f.home, '..'), f.places)).toBeUndefined();
  expect(await projectRootOf(join(f.profile, 'chats', 'one'), f.places)).toBeUndefined();
});

test("reads the root's file and each folder's down to where the conversation works, AGENTS.md first", async () => {
  const f = await fixture();
  const ui = join(f.repo, 'packages', 'ui');

  await write(join(f.repo, 'CLAUDE.md'), 'Root, for Claude.');
  await write(join(f.repo, 'packages', 'AGENTS.md'), 'Packages.');
  await write(join(f.repo, 'packages', 'CLAUDE.md'), 'Packages, for Claude.');
  await write(join(ui, 'src', 'AGENTS.md'), 'Below.');
  await write(join(f.home, 'AGENTS.md'), 'Home.');

  expect(await projectInstructionFiles(f.repo, f.places)).toEqual({
    root: f.repo,
    files: ['CLAUDE.md'],
  });
  expect((await projectInstructionFiles(ui, f.places)).files).toEqual([
    'CLAUDE.md',
    join('packages', 'AGENTS.md'),
  ]);
  expect(await projectInstructionFiles(f.home, f.places)).toEqual({ root: undefined, files: [] });
});

test("finds the folders' files between the conversation's folder and a file it used", async () => {
  const f = await fixture();
  const file = join(f.repo, 'packages', 'ui', 'src', 'button.ts');

  await write(join(f.repo, 'AGENTS.md'), 'Root.');
  await write(join(f.repo, 'packages', 'AGENTS.md'), 'Packages.');
  await write(join(f.repo, 'packages', 'ui', 'src', 'CLAUDE.md'), 'Source.');
  await write(file, 'export {};');

  expect(await folderInstructionFiles(f.repo, file, f.places)).toEqual([
    join('packages', 'AGENTS.md'),
    join('packages', 'ui', 'src', 'CLAUDE.md'),
  ]);
  // The root's own is the project's, a file beside it reaches no folder, and neither does one outside.
  expect(await folderInstructionFiles(f.repo, join(f.repo, 'README.md'), f.places)).toEqual([]);
  expect(await folderInstructionFiles(f.repo, join(f.worktree, 'a.ts'), f.places)).toEqual([]);
  expect(await folderInstructionFiles(join(f.repo, 'packages'), file, f.places)).toEqual([
    join('packages', 'ui', 'src', 'CLAUDE.md'),
  ]);
});

test('a folder Git ignores brings no instructions, while an ignored file in a kept folder does', async () => {
  const f = await fixture();
  const repo = join(f.home, 'dev', 'app');

  await mkdir(repo, { recursive: true });
  await Bun.spawn(['git', 'init', '--quiet', repo]).exited;
  await write(join(repo, '.gitignore'), 'node_modules/\nAGENTS.md\n');
  await write(join(repo, 'node_modules', 'left-pad', 'AGENTS.md'), 'A package says so.');
  await write(join(repo, 'node_modules', 'left-pad', 'index.js'), '');
  await write(join(repo, 'src', 'AGENTS.md'), 'Ours, copied in.');
  await write(join(repo, 'src', 'main.ts'), '');

  expect(
    await folderInstructionFiles(
      repo,
      join(repo, 'node_modules', 'left-pad', 'index.js'),
      f.places,
    ),
  ).toEqual([]);
  expect(await folderInstructionFiles(repo, join(repo, 'src', 'main.ts'), f.places)).toEqual([
    join('src', 'AGENTS.md'),
  ]);
});

type Doc = { nested: string[] };

// A conversation's documents: its folders' files so far, and whether it's sandboxed.
const conversation = (sandboxed = false) => {
  const doc: Doc = { nested: [] };
  let commits = 0;

  const snapshot = async (kind: unknown) => {
    if (kind === ProjectInstructionsDoc) return doc;

    return kind === ItemDoc ? { item: { sandboxed } } : undefined;
  };

  const api = {
    conversationId: 'conversation',
    snapshot,
    commit: async (change: (tx: { doc: () => Promise<Doc> }) => Promise<void>) => {
      commits += 1;
      await change({ doc: async () => doc });
    },
  } as unknown as Parameters<ReturnType<typeof createFolderInstructionsNote>>[2];

  const input = (cwd: string) =>
    ({
      conversationId: 'conversation',
      env: { cwd },
      read: { snapshot },
    }) as unknown as PromptInput;

  return { doc, api, input, commits: () => commits };
};

const sections = async (
  f: Awaited<ReturnType<typeof fixture>>,
  chat: ReturnType<typeof conversation>,
  cwd: string,
  hidden: string[] = [],
) => {
  const extension = createProjectInstructionsExtension({
    ...f.places,
    globalFile: join(f.profile, 'AGENTS.md'),
    rules: hidden.map((path) => ({ path, access: 'hidden' as const })),
  });

  return Promise.all(
    (extension.sections ?? []).map((section) =>
      section.render(chat.input(cwd), BACKGROUND_CONTEXT),
    ),
  );
};

test("a folder's file joins once a file under it is used, and is written down only when new", async () => {
  const f = await fixture();
  const chat = conversation();
  const note = createFolderInstructionsNote(f.places);

  await write(join(f.repo, 'AGENTS.md'), 'Root rules.\n');
  await write(join(f.repo, 'packages', 'ui', 'AGENTS.md'), 'UI rules.\n');
  await write(join(f.repo, 'packages', 'ui', 'button.ts'), 'export {};');

  const [project, waiting] = await sections(f, chat, f.repo);

  expect(project).toContain('From AGENTS.md:\n\nRoot rules.');
  expect(waiting).toContain('once you use read, edit or write on a file under that folder');

  await note(f.repo, 'README.md', chat.api, BACKGROUND_CONTEXT);
  expect(chat.commits()).toBe(0);
  await note(f.repo, 'packages/ui/button.ts', chat.api, BACKGROUND_CONTEXT);
  await note(f.repo, join(f.repo, 'packages', 'ui', 'button.ts'), chat.api, BACKGROUND_CONTEXT);
  expect(chat.commits()).toBe(1);
  expect(chat.doc.nested).toEqual([join('packages', 'ui', 'AGENTS.md')]);

  expect((await sections(f, chat, f.repo))[1]).toContain(
    `From ${join('packages', 'ui', 'AGENTS.md')}:\n\nUI rules.`,
  );
  // Outside a project, as in a general chat's own folder, neither section is there.
  expect(await sections(f, chat, join(f.profile, 'chats'))).toEqual([undefined, undefined]);
});

test("leaves out the owner's global file, an empty one, and for a sandboxed chat a link to what's hidden", async () => {
  const f = await fixture();
  const secret = join(f.home, '.pi', 'agent', 'auth.json');

  await write(secret, 'SECRET-TOKEN');
  await write(join(f.profile, 'AGENTS.md'), 'Global rules.');
  await symlink(secret, join(f.repo, 'AGENTS.md'));

  // An ordinary conversation follows the link, as Pi in the terminal does.
  expect((await sections(f, conversation(), f.repo, [secret]))[0]).toContain('SECRET-TOKEN');
  expect((await sections(f, conversation(true), f.repo, [secret]))[0]).toBeUndefined();

  await rm(join(f.repo, 'AGENTS.md'));
  await symlink(join(f.profile, 'AGENTS.md'), join(f.repo, 'AGENTS.md'));
  expect((await sections(f, conversation(), f.repo))[0]).toBeUndefined();

  await rm(join(f.repo, 'AGENTS.md'));
  await write(join(f.repo, 'AGENTS.md'), '  \n');
  expect((await sections(f, conversation(), f.repo))[0]).toBeUndefined();

  await write(join(f.repo, 'AGENTS.md'), 'x'.repeat(70_000));
  expect((await sections(f, conversation(), f.repo))[0]).toContain(
    '[Cut here: the file is longer than Visor loads.]',
  );
});
