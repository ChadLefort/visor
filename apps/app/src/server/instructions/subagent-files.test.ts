import { afterEach, expect, test } from 'bun:test';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkSubagent, createSubagentFiles } from './subagent-files';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const agent = (description: string) => `---\ndescription: ${description}\n---\nHelp.`;

const write = async (directory: string, name: string, text = agent(name)) => {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${name}.md`), text);
};

// The Agents directory, the profile's agents folder and one project, all empty to start.
const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-subagent-files-'));
  const project = join(root, 'project');

  folders.push(root);
  await mkdir(project);

  const places = {
    root,
    project,
    pi: join(root, 'pi-agents'),
    visor: join(root, 'profile', 'agents'),
    projectPi: join(project, '.pi', 'agents'),
    projectVisor: join(project, '.visor', 'agents'),
  };

  const files = createSubagentFiles({
    settings: async () => ({ agentsRoot: places.pi }),
    profileAgents: places.visor,
    projects: async () => [project],
  });

  return { ...places, files };
};

const rows = (files: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>['files']['list']>>) =>
  files.files.map(({ scope, folder, name, replaced, replaces }) =>
    [scope, folder, name, replaced ? 'replaced' : replaces ? 'replaces' : ''].join(' ').trim(),
  );

test('lists every folder lowest first and marks which definition of a name wins', async () => {
  const f = await fixture();

  await write(f.pi, 'Coder');
  await write(f.pi, 'Reviewer');
  await write(f.visor, 'Reviewer');
  await write(f.projectPi, 'Coder');
  await write(f.projectVisor, 'Docs');

  expect(rows(await f.files.list())).toEqual([
    'global pi Coder',
    'global pi Reviewer replaced',
    'global visor Reviewer replaces',
  ]);

  const project = await f.files.list(f.project);

  expect(project.folders.map(({ path }) => path)).toEqual([
    f.pi,
    f.visor,
    f.projectPi,
    f.projectVisor,
  ]);
  expect(rows(project)).toEqual([
    'global pi Coder replaced',
    'global pi Reviewer replaced',
    'global visor Reviewer replaces',
    'project pi Coder replaces',
    'project visor Docs',
  ]);
});

test('a file the catalog cannot read is a row with its mistake, beside the ones it can', async () => {
  const f = await fixture();

  await write(f.pi, 'Good');
  await write(f.pi, 'Broken', '---\ntools: [\n---\nBroken');
  await write(f.pi, 'Plain', 'No front matter.');
  await writeFile(join(f.root, 'notes.txt'), 'Notes');
  await symlink(join(f.root, 'notes.txt'), join(f.pi, 'Link.md'));

  const files = Object.fromEntries((await f.files.list()).files.map((file) => [file.name, file]));

  expect(files.Good).toMatchObject({
    look: { description: 'Good', enabled: true },
    text: agent('Good'),
  });
  expect(files.Good?.error).toBeUndefined();
  expect(files.Broken).toMatchObject({ error: 'Malformed agent Broken frontmatter.' });
  expect(files.Broken?.text).toContain('tools: [');
  expect(files.Plain?.error).toBe('Agent Plain requires YAML frontmatter.');
  expect(files.Link).toMatchObject({
    error: 'Its link leads to something other than a .md file.',
    target: join(f.root, 'notes.txt'),
    text: '',
  });
});

test('a profile folder linked to the Agents directory lists once, as the profile folder', async () => {
  const f = await fixture();

  await write(f.pi, 'Coder');
  await mkdir(join(f.root, 'profile'));
  await symlink(f.pi, f.visor, 'dir');

  const listed = await f.files.list();

  expect(listed.folders).toEqual([{ scope: 'global', folder: 'visor', path: f.visor }]);
  expect(rows(listed)).toEqual(['global visor Coder']);
});

test('a save writes through a link, and a rename or delete moves only the link', async () => {
  const f = await fixture();
  const dotfiles = join(f.root, 'dotfiles');

  await write(dotfiles, 'Reviewer', agent('Old'));
  await mkdir(f.pi, { recursive: true });
  await symlink(join(dotfiles, 'Reviewer.md'), join(f.pi, 'Reviewer.md'));

  const place = { folder: 'pi', name: 'Reviewer' } as const;

  expect(await f.files.save({ ...place, text: agent('New') })).toMatchObject({
    target: join(dotfiles, 'Reviewer.md'),
    look: { description: 'New' },
  });
  expect((await lstat(join(f.pi, 'Reviewer.md'))).isSymbolicLink()).toBe(true);
  expect(await readFile(join(dotfiles, 'Reviewer.md'), 'utf8')).toBe(agent('New'));

  expect(await f.files.rename({ ...place, to: 'Critic' })).toMatchObject({ name: 'Critic' });
  expect((await lstat(join(f.pi, 'Critic.md'))).isSymbolicLink()).toBe(true);

  await f.files.remove({ folder: 'pi', name: 'Critic' });
  expect(rows(await f.files.list())).toEqual([]);
  expect(await readFile(join(dotfiles, 'Reviewer.md'), 'utf8')).toBe(agent('New'));
});

test('a new definition makes its folder, and never lands on a name already there', async () => {
  const f = await fixture();
  const place = { project: f.project, folder: 'visor', name: 'Docs' } as const;

  expect(await f.files.create({ ...place, text: agent('Docs') })).toMatchObject({
    scope: 'project',
    path: join(f.projectVisor, 'Docs.md'),
  });
  await expect(f.files.create({ ...place, name: 'docs', text: agent('Docs') })).rejects.toThrow(
    'docs is already in that folder.',
  );
  await write(f.projectVisor, 'Other');
  await expect(f.files.rename({ ...place, name: 'Other', to: 'DOCS' })).rejects.toThrow(
    'DOCS is already in that folder.',
  );
  // Its own name in another case is a rename, not a clash.
  expect(await f.files.rename({ ...place, to: 'DOCS' })).toMatchObject({ name: 'DOCS' });
});

test('refuses a definition with a mistake, a missing file and a project that is not the owner’s', async () => {
  const f = await fixture();

  await write(f.pi, 'Coder');

  const place = { folder: 'pi', name: 'Coder' } as const;

  await expect(f.files.save({ ...place, text: 'No front matter.' })).rejects.toThrow(
    'Agent Coder requires YAML frontmatter.',
  );
  await expect(
    f.files.save({ ...place, text: `${agent('Big')}${'x'.repeat(64_000)}` }),
  ).rejects.toThrow("It's over 64 KB");
  expect(await readFile(join(f.pi, 'Coder.md'), 'utf8')).toBe(agent('Coder'));

  await expect(f.files.save({ ...place, name: 'Gone', text: agent('Gone') })).rejects.toThrow(
    "Gone.md isn't in that folder any more.",
  );
  // A link that leads out of the definitions is never written through.
  await writeFile(join(f.root, 'notes.txt'), 'Notes');
  await symlink(join(f.root, 'notes.txt'), join(f.pi, 'Link.md'));
  await expect(f.files.save({ ...place, name: 'Link', text: agent('Link') })).rejects.toThrow(
    'Its link leads to something other than a .md file.',
  );
  expect(await readFile(join(f.root, 'notes.txt'), 'utf8')).toBe('Notes');

  await expect(f.files.list(join(f.root, 'elsewhere'))).rejects.toThrow();
  await expect(
    f.files.create({ project: f.root, folder: 'visor', name: 'Docs', text: agent('Docs') }),
  ).rejects.toThrow();
});

test('checks text the way the catalog reads a file', () => {
  expect(
    checkSubagent(
      'Reviewer',
      '---\ndescription: Reviews\ncolor: yellow\nicon: "\\uf002"\nmodel: openai/gpt\nthinking: high\nenabled: false\n---\nReview.',
    ),
  ).toEqual({
    look: {
      description: 'Reviews',
      color: 'yellow',
      icon: '\uf002',
      model: 'openai/gpt',
      thinking: 'high',
      enabled: false,
    },
  });
  expect(checkSubagent('Reviewer', '---\nthinking: lots\n---\nReview.')).toEqual({
    error: 'Invalid agent Reviewer thinking level.',
  });
});
