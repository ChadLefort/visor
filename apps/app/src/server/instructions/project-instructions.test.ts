import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';

import { createConfinement } from '~/server/files/confinement';
import { ItemDoc } from '~/server/workflow/documents';

import {
  createDirectoryInstructionsNote,
  createProjectInstructionsExtension,
} from './project-instructions';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const write = async (path: string, text: string) => {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, text);
};

const fixture = async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-project-instructions-')));
  const profile = join(home, '.config', 'visor');
  const repo = join(home, 'dev', 'site');
  const worktree = join(home, 'dev', 'site.worktrees', 'fix');

  directories.push(home);
  await mkdir(join(repo, '.git'), { recursive: true });
  await write(join(worktree, '.git'), 'gitdir: elsewhere\n');
  await mkdir(profile, { recursive: true });

  const places = { home, profile };

  return { home, profile, repo, worktree, places };
};

type Doc = { nested: string[] };

const conversation = (item: { sandboxed?: true; readOnly?: string[] } = {}) => {
  const doc: Doc = { nested: [] };
  let commits = 0;

  const snapshot = async (kind: unknown) => (kind === ItemDoc ? { item } : doc);

  const api = {
    conversationId: 'conversation',
    snapshot,
    commit: async (change: (tx: { doc: () => Promise<Doc> }) => Promise<void>) => {
      commits += 1;
      await change({ doc: async () => doc });
    },
  } as unknown as Parameters<ReturnType<typeof createDirectoryInstructionsNote>>[2];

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
  limit = 60_000,
) => {
  const extension = createProjectInstructionsExtension({
    ...f.places,
    globalFile: join(f.profile, 'AGENTS.md'),
    confinement: createConfinement(join(f.profile, 'memory')),
    limit: async () => limit,
  });

  return Promise.all(
    (extension.sections ?? []).map(async (section) =>
      section.render(chat.input(cwd), BACKGROUND_CONTEXT),
    ),
  );
};

const noted = async (
  places: Awaited<ReturnType<typeof fixture>>['places'],
  cwd: string,
  file: string,
) => {
  const chat = conversation();

  await createDirectoryInstructionsNote(places)(cwd, file, chat.api, BACKGROUND_CONTEXT);

  return chat.doc.nested;
};

test('a project is the nearest repository, a worktree included, and never home or the profile', async () => {
  const f = await fixture();
  const chat = conversation();
  const project = async (cwd: string) => (await sections(f, chat, cwd))[0];

  await write(join(f.repo, 'AGENTS.md'), 'Site rules.');
  await write(join(f.worktree, 'AGENTS.md'), 'Fix rules.');
  await write(join(f.home, 'AGENTS.md'), 'Home rules.');
  await write(join(f.home, 'notes', 'AGENTS.md'), 'Notes rules.');
  await mkdir(join(f.repo, 'packages', 'ui'), { recursive: true });
  await mkdir(join(f.worktree, 'src'), { recursive: true });
  await mkdir(join(f.profile, 'chats', 'one'), { recursive: true });
  await mkdir(join(f.home, '.git'));

  expect(await project(join(f.repo, 'packages', 'ui'))).toEndWith('From AGENTS.md:\n\nSite rules.');
  expect(await project(join(f.worktree, 'src'))).toEndWith('From AGENTS.md:\n\nFix rules.');
  expect(await project(join(f.home, 'notes'))).toEndWith('From AGENTS.md:\n\nNotes rules.');
  expect(await project(join(f.home, 'notes'))).not.toContain('Home rules.');
  expect(await sections(f, chat, f.home)).toEqual([undefined, undefined]);
  expect(await sections(f, chat, join(f.home, '..'))).toEqual([undefined, undefined]);
  expect(await sections(f, chat, join(f.profile, 'chats', 'one'))).toEqual([undefined, undefined]);
});

test("reads the root's file and each directory's down to where the conversation works, AGENTS.md first", async () => {
  const f = await fixture();
  const chat = conversation();
  const project = async (cwd: string) => (await sections(f, chat, cwd))[0];
  const ui = join(f.repo, 'packages', 'ui');

  await write(join(f.repo, 'CLAUDE.md'), 'Root, for Claude.');
  await write(join(f.repo, 'packages', 'AGENTS.md'), 'Packages.');
  await write(join(f.repo, 'packages', 'CLAUDE.md'), 'Packages, for Claude.');
  await write(join(ui, 'src', 'AGENTS.md'), 'Below.');
  await write(join(f.home, 'AGENTS.md'), 'Home.');

  expect(await project(f.repo)).toEndWith('From CLAUDE.md:\n\nRoot, for Claude.');
  expect(await project(f.repo)).not.toContain('Packages');
  expect(await project(ui)).toEndWith(
    `From CLAUDE.md:\n\nRoot, for Claude.\n\nFrom ${join('packages', 'AGENTS.md')}:\n\nPackages.`,
  );
  expect(await project(ui)).not.toContain('Home.');
  expect(await project(f.home)).toBeUndefined();
});

test("finds the directories' files between the conversation's directory and a file it used", async () => {
  const f = await fixture();
  const file = join(f.repo, 'packages', 'ui', 'src', 'button.ts');

  await write(join(f.repo, 'AGENTS.md'), 'Root.');
  await write(join(f.repo, 'packages', 'AGENTS.md'), 'Packages.');
  await write(join(f.repo, 'packages', 'ui', 'src', 'CLAUDE.md'), 'Source.');
  await write(file, 'export {};');

  expect(await noted(f.places, f.repo, file)).toEqual([
    join('packages', 'AGENTS.md'),
    join('packages', 'ui', 'src', 'CLAUDE.md'),
  ]);
  expect(await noted(f.places, f.repo, join(f.repo, 'README.md'))).toEqual([]);
  expect(await noted(f.places, f.repo, join(f.worktree, 'a.ts'))).toEqual([]);
  expect(await noted(f.places, join(f.repo, 'packages'), file)).toEqual([
    join('packages', 'ui', 'src', 'CLAUDE.md'),
  ]);
});

test('a directory Git ignores brings no instructions, while an ignored file in a kept directory does', async () => {
  const f = await fixture();
  const repo = join(f.home, 'dev', 'app');

  await mkdir(repo, { recursive: true });
  await Bun.spawn(['git', 'init', '--quiet', repo]).exited;
  await write(join(repo, '.gitignore'), 'node_modules/\nAGENTS.md\n');
  await write(join(repo, 'node_modules', 'left-pad', 'AGENTS.md'), 'A package says so.');
  await write(join(repo, 'node_modules', 'left-pad', 'index.js'), '');
  await write(join(repo, 'src', 'AGENTS.md'), 'Ours, copied in.');
  await write(join(repo, 'src', 'main.ts'), '');

  expect(await noted(f.places, repo, join(repo, 'node_modules', 'left-pad', 'index.js'))).toEqual(
    [],
  );
  expect(await noted(f.places, repo, join(repo, 'src', 'main.ts'))).toEqual([
    join('src', 'AGENTS.md'),
  ]);
});

test("a directory's file joins once a file under it is used, and is written down only when new", async () => {
  const f = await fixture();
  const chat = conversation();
  const note = createDirectoryInstructionsNote(f.places);

  await write(join(f.repo, 'AGENTS.md'), 'Root rules.\n');
  await write(join(f.repo, 'packages', 'ui', 'AGENTS.md'), 'UI rules.\n');
  await write(join(f.repo, 'packages', 'ui', 'button.ts'), 'export {};');

  const [project, waiting] = await sections(f, chat, f.repo);

  expect(project).toContain('From AGENTS.md:\n\nRoot rules.');
  expect(waiting).toContain('once you use read, edit or write on a file under that directory');

  await note(f.repo, 'README.md', chat.api, BACKGROUND_CONTEXT);
  expect(chat.commits()).toBe(0);
  await note(f.repo, 'packages/ui/button.ts', chat.api, BACKGROUND_CONTEXT);
  await note(f.repo, join(f.repo, 'packages', 'ui', 'button.ts'), chat.api, BACKGROUND_CONTEXT);
  expect(chat.commits()).toBe(1);
  expect(chat.doc.nested).toEqual([join('packages', 'ui', 'AGENTS.md')]);

  expect((await sections(f, chat, f.repo))[1]).toContain(
    `From ${join('packages', 'ui', 'AGENTS.md')}:\n\nUI rules.`,
  );
  expect(await sections(f, chat, join(f.profile, 'chats'))).toEqual([undefined, undefined]);
});

test("leaves out the owner's global file, an empty one, and for a memory review a link out of its checkouts", async () => {
  const f = await fixture();
  const secret = join(f.home, '.pi', 'agent', 'auth.json');

  await write(secret, 'SECRET-TOKEN');
  await write(join(f.profile, 'AGENTS.md'), 'Global rules.');
  await symlink(secret, join(f.repo, 'AGENTS.md'));

  const review = conversation({ sandboxed: true, readOnly: [f.repo] });

  expect((await sections(f, conversation(), f.repo))[0]).toContain('SECRET-TOKEN');
  expect((await sections(f, review, f.repo))[0]).toBeUndefined();

  await rm(join(f.repo, 'AGENTS.md'));
  await write(join(f.repo, 'AGENTS.md'), 'Repo rules.');
  expect((await sections(f, review, f.repo))[0]).toEndWith('Repo rules.');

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
  expect((await sections(f, conversation(), f.repo, 100_000))[0]).not.toContain('[Cut here');
  expect((await sections(f, conversation(), f.repo, 20_000))[0]).toContain(
    `${'x'.repeat(20_000)}\n\n[Cut here`,
  );
  expect((await sections(f, conversation(), f.repo, 20_000))[0]).not.toContain('x'.repeat(20_001));
});
