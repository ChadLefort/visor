import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';

import { loadAgentCatalog, parseAgentDefinition, resolveAgentModel } from './agent-catalog';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const temporary = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-agent-catalog-'));

  directories.push(root);

  return root;
};

const definition =
  '---\nname: ignored\ndescription: Actual project agent\n---\nInspect source, never grant permissions.';

const folders = (agentsRoot: string) => ({ agentsRoot, profileAgents: `${agentsRoot}-profile` });

const writeAgent = async (directory: string, name = 'Explore', content = definition) => {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${name}.md`), content);
};

it('combines global and project definitions, with project overrides and no cross-project leakage', async () => {
  const root = await temporary();
  const globalDirectory = join(root, 'global');
  const project = join(root, 'project');
  const other = join(root, 'other');

  await writeAgent(globalDirectory, 'Global');
  await writeAgent(globalDirectory, 'Explore', '---\ndescription: Global explorer\n---\nGlobal');
  await writeAgent(join(project, '.pi', 'agents'));
  expect(
    (await loadAgentCatalog({ workspace: project }, folders(globalDirectory))).definitions.map(
      (item) => item.name,
    ),
  ).toEqual(['Explore', 'Global']);
  expect(
    (await loadAgentCatalog({ workspace: other }, folders(globalDirectory))).definitions.map(
      (item) => item.name,
    ),
  ).toEqual(['Explore', 'Global']);
  await mkdir(join(other, '.pi', 'agents'), { recursive: true });

  const combined = await loadAgentCatalog({ workspace: project }, folders(globalDirectory));

  expect(combined.definitions.find((item) => item.name === 'Explore')).toMatchObject({
    source: 'project',
    description: 'Actual project agent',
  });
  expect(
    (await loadAgentCatalog({ workspace: other }, folders(globalDirectory))).definitions.every(
      (item) => item.source === 'global',
    ),
  ).toBe(true);
});

it('supports a trusted directory symlink and source-project fallback for an otherwise empty worktree', async () => {
  const root = await temporary();
  const sourceProject = join(root, 'source');
  const workspace = join(root, 'worktree');
  const definitions = join(root, 'trusted-definitions');

  await writeAgent(definitions);
  await mkdir(join(sourceProject, '.pi'), { recursive: true });
  await symlink(definitions, join(sourceProject, '.pi', 'agents'), 'dir');

  const globalDirectory = join(root, 'empty-global');

  expect(
    (await loadAgentCatalog({ workspace, sourceProject }, folders(globalDirectory))).definitions[0]
      ?.name,
  ).toBe('Explore');
  await writeAgent(join(workspace, '.pi', 'agents'), 'Worktree');
  expect(
    (
      await loadAgentCatalog({ workspace, sourceProject }, folders(globalDirectory))
    ).definitions.map((item) => item.name),
  ).toEqual(['Worktree']);
});

it("reads Visor's folders beside Pi's, and prefers Visor's for a name both define", async () => {
  const root = await temporary();
  const globalDirectory = join(root, 'global');
  const project = join(root, 'project');
  const agent = (description: string) => `---\ndescription: ${description}\n---\nHelp.`;

  await writeAgent(globalDirectory, 'Coder', agent('Pi coder'));
  await writeAgent(globalDirectory, 'Reviewer', agent('Pi reviewer'));
  await writeAgent(folders(globalDirectory).profileAgents, 'Reviewer', agent('Visor reviewer'));
  await writeAgent(folders(globalDirectory).profileAgents, 'Scout', agent('Visor scout'));
  expect(
    (await loadAgentCatalog({}, folders(globalDirectory))).definitions.map(
      ({ name, description, source }) => [name, description, source],
    ),
  ).toEqual([
    ['Coder', 'Pi coder', 'global'],
    ['Reviewer', 'Visor reviewer', 'global'],
    ['Scout', 'Visor scout', 'global'],
  ]);
  await writeAgent(join(project, '.pi', 'agents'), 'Coder', agent('Project Pi coder'));
  await writeAgent(join(project, '.pi', 'agents'), 'Scout', agent('Project Pi scout'));
  await writeAgent(join(project, '.visor', 'agents'), 'Scout', agent('Project Visor scout'));
  expect(
    (await loadAgentCatalog({ workspace: project }, folders(globalDirectory))).definitions.map(
      ({ name, description, source }) => [name, description, source],
    ),
  ).toEqual([
    ['Coder', 'Project Pi coder', 'project'],
    ['Reviewer', 'Visor reviewer', 'global'],
    ['Scout', 'Project Visor scout', 'project'],
  ]);
});

it("keeps a worktree's own catalog when it has only .visor/agents", async () => {
  const root = await temporary();
  const sourceProject = join(root, 'source');
  const workspace = join(root, 'worktree');
  const globalDirectory = join(root, 'empty-global');

  await writeAgent(join(sourceProject, '.visor', 'agents'), 'Source');
  expect(
    (
      await loadAgentCatalog({ workspace, sourceProject }, folders(globalDirectory))
    ).definitions.map((item) => item.name),
  ).toEqual(['Source']);
  await writeAgent(join(workspace, '.visor', 'agents'), 'Worktree');
  expect(
    (
      await loadAgentCatalog({ workspace, sourceProject }, folders(globalDirectory))
    ).definitions.map((item) => item.name),
  ).toEqual(['Worktree']);
});

it('never falls back to global for malformed, disabled, or unsafe symlinked definitions', async () => {
  const root = await temporary();
  const directory = join(root, '.pi', 'agents');
  const globalDirectory = join(root, 'global');

  await writeAgent(globalDirectory, 'Global');
  await writeAgent(directory, 'Bad', '---\ntools: [\n---\nBad');
  await expect(loadAgentCatalog({ workspace: root }, folders(globalDirectory))).rejects.toThrow(
    'Malformed',
  );
  await writeAgent(directory, 'Bad', '---\nenabled: false\n---\nDisabled');

  const catalog = await loadAgentCatalog({ workspace: root }, folders(globalDirectory));

  expect(catalog.definitions[0]?.source).toBe('project');
  expect(catalog.definitions[0]?.enabled).toBe(false);
  await rm(join(directory, 'Bad.md'));
  await symlink(join(globalDirectory, 'Global.md'), join(directory, 'Link.md'));
  expect(
    (await loadAgentCatalog({ workspace: root }, folders(globalDirectory))).definitions.find(
      (item) => item.name === 'Link',
    )?.name,
  ).toBe('Link');
  await rm(join(directory, 'Link.md'));
  await writeFile(join(root, 'credentials.json'), '{}');
  await symlink(join(root, 'credentials.json'), join(directory, 'Link.md'));
  await expect(loadAgentCatalog({ workspace: root }, folders(globalDirectory))).rejects.toThrow(
    'regular Markdown',
  );
});

it('loads a Stow-style global catalog of individually linked Markdown files', async () => {
  const root = await temporary();
  const globalDirectory = join(root, 'home', '.pi', 'agent', 'agents');
  const dotfiles = join(root, 'dotfiles', 'pi', '.pi', 'agent', 'agents');

  await writeAgent(dotfiles, 'Coder');
  await writeAgent(dotfiles, 'Auth-Reviewer');
  await mkdir(globalDirectory, { recursive: true });
  await symlink(join(dotfiles, 'Coder.md'), join(globalDirectory, 'Coder.md'));
  await symlink(join(dotfiles, 'Auth-Reviewer.md'), join(globalDirectory, 'Auth-Reviewer.md'));

  const catalog = await loadAgentCatalog(
    { workspace: join(root, 'project') },
    folders(globalDirectory),
  );

  expect(catalog.definitions.every((item) => item.source === 'global')).toBe(true);
  expect(catalog.definitions.map((item) => item.name)).toEqual(['Auth-Reviewer', 'Coder']);
});

it('keeps an old tool name an agent may not use off under the tool that took it over, and leaves its allowed tools as written', () => {
  expect(
    parseAgentDefinition(
      'Old',
      '---\ntools: [read, cron_list]\ndisallowed_tools: vault_save_login, bash\n---\nPrompt',
    ),
  ).toMatchObject({ tools: ['read', 'cron_list'], disallowedTools: ['vault', 'bash'] });
});

it('parses native settings and strictly resolves configured model/thinking without parent substitution', async () => {
  const parsed = parseAgentDefinition(
    'Native',
    '---\ndisplay_name: Native Agent\nmodel: named/alternate\nthinking: off\nmax_turns: 0\nprompt_mode: replace\ntools: [read, "ext:coding-tools"]\ndisallowed_tools: write, edit\nskills: docs-cli\n---\nNative prompt',
  );

  expect(parsed).toMatchObject({
    name: 'Native',
    tools: ['read', 'ext:coding-tools'],
    disallowedTools: ['write', 'edit'],
  });

  const models = createModels();

  models.setProvider(fauxProvider({ provider: 'named', models: [{ id: 'alternate' }] }).provider);

  const inherited = {
    model: { provider: 'parent', modelId: 'other' },
    thinkingLevel: 'off' as const,
  };

  expect(await resolveAgentModel({ models }, parsed, inherited)).toEqual({
    model: { provider: 'named', modelId: 'alternate' },
    thinkingLevel: 'off',
  });
  await expect(
    resolveAgentModel(
      { models },
      { ...parsed, model: { provider: 'missing', modelId: 'missing' } },
      inherited,
    ),
  ).rejects.toThrow('unavailable');
  await expect(
    resolveAgentModel({ models }, { ...parsed, thinking: 'high' }, inherited),
  ).rejects.toThrow('does not support');
  expect(parseAgentDefinition('Coder', '---\ntools: none\n---\nCode').tools).toEqual([]);

  for (const field of ['enabled: yes', 'tools: 123', 'thinking: invented', 'model: unqualified']) {
    expect(() => parseAgentDefinition('Bad', `---\n${field}\n---\nPrompt`)).toThrow();
  }
});

it('reads the color and Nerd Font icon from frontmatter, ignoring ones it cannot show', () => {
  const agent = (fields: string) =>
    parseAgentDefinition('Explore', `---\ndescription: Explorer\n${fields}\n---\nRead.`);

  expect(agent('color: purple\nicon: "\u{f021e}"')).toMatchObject({
    color: 'purple',
    icon: '\u{f021e}',
  });

  const ignored = agent('color: chartreuse\nicon: "not a glyph"');

  expect(ignored.color).toBeUndefined();
  expect(ignored.icon).toBeUndefined();
});
