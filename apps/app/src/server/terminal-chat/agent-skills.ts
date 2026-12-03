import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { loadSkills, loadSkillsFromDir, parseFrontmatter } from '@earendil-works/pi-coding-agent';
import { chatHarnessForProgram, terminalMenu } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatHarness, TerminalMenuItem } from '@visor/shared/terminal/terminal-chat';

import type { KnownFolder } from '~/server/code/folders';
import { homeDirectory } from '~/server/runtime/home';

type Named = { name: string; description: string };

const upToRepo = (cwd: string) => {
  const folders: string[] = [];

  for (let folder = cwd; ; folder = dirname(folder)) {
    folders.push(folder);

    if (existsSync(join(folder, '.git'))) return folders;

    if (dirname(folder) === folder) return [cwd];
  }
};

const skillsIn = (folders: string[]): Named[] =>
  folders.flatMap((dir) => loadSkillsFromDir({ dir, source: 'agent' }).skills);

const described = (file: string) => {
  const text = readFileSync(file, 'utf8');
  const { frontmatter, body } = parseFrontmatter<{ description?: unknown }>(text);

  const line =
    body
      .split('\n')
      .find((item) => item.trim())
      ?.trim() ?? '';

  return typeof frontmatter.description === 'string' ? frontmatter.description : line.slice(0, 120);
};

const markdownIn = (folders: string[], nested: boolean, joiner: string): Named[] =>
  folders.flatMap((folder) => {
    if (!existsSync(folder)) return [];

    const pattern = new Bun.Glob(nested ? '**/*.md' : '*.md');

    return [...pattern.scanSync({ cwd: folder, followSymlinks: true })].map((path) => ({
      name: path.replace(/\.md$/, '').split('/').join(joiner),
      description: described(join(folder, path)),
    }));
  });

const as = (prefix: '/' | '$', items: Named[]): TerminalMenuItem[] =>
  items.map(({ name, description }) => ({
    name,
    description,
    typed: prefix + name,
    argument: '[request]',
    searchOnly: true,
  }));

const READERS: Record<TerminalChatHarness, (cwd: string, home: string) => TerminalMenuItem[]> = {
  claude: (cwd, home) => {
    const roots = [home, ...upToRepo(cwd)].map((folder) => join(folder, '.claude'));

    return as('/', [
      ...skillsIn(roots.map((root) => join(root, 'skills'))),
      ...markdownIn(
        roots.map((root) => join(root, 'commands')),
        true,
        ':',
      ),
    ]);
  },
  pi: (cwd, home) => {
    const agentDir = join(home, '.pi', 'agent');
    const own = loadSkills({ cwd, agentDir, skillPaths: [], includeDefaults: true }).skills;

    const shared = skillsIn(
      [home, ...upToRepo(cwd)].map((folder) => join(folder, '.agents', 'skills')),
    );

    return [
      ...as(
        '/',
        [...own, ...shared].map(({ name, description }) => ({
          name: `skill:${name}`,
          description,
        })),
      ),
      ...as('/', markdownIn([join(agentDir, 'prompts'), join(cwd, '.pi', 'prompts')], false, '/')),
    ];
  },
  codex: (cwd, home) =>
    as(
      '$',
      skillsIn([
        join(home, '.codex', 'skills'),
        ...[home, ...upToRepo(cwd)].map((folder) => join(folder, '.agents', 'skills')),
        ...upToRepo(cwd).map((folder) => join(folder, '.codex', 'skills')),
      ]),
    ),
  opencode: (cwd, home) =>
    as(
      '/',
      markdownIn(
        [
          join(home, '.config', 'opencode'),
          ...upToRepo(cwd).map((folder) => join(folder, '.opencode')),
        ].flatMap((folder) => [join(folder, 'command'), join(folder, 'commands')]),
        true,
        '/',
      ),
    ),
  antigravity: () => [],
};

export const paneComposer = async (
  program: string,
  cwd: string | undefined,
  known: KnownFolder,
) => {
  const harness = chatHarnessForProgram(program);

  return {
    folder: cwd && (await known(cwd)) ? cwd : null,
    skills: harness && cwd ? readAgentSkills(harness, cwd, homeDirectory()) : [],
  };
};

export const readAgentSkills = (harness: TerminalChatHarness, cwd: string, home: string) => {
  const seen = new Set(terminalMenu(harness).map(({ typed }) => typed));

  return READERS[harness](cwd, home)
    .filter(({ typed }) => !seen.has(typed) && seen.add(typed))
    .sort((first, second) => first.name.localeCompare(second.name));
};
