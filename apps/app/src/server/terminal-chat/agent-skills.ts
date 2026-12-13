import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type {
  loadSkills,
  loadSkillsFromDir,
  parseFrontmatter,
} from '@earendil-works/pi-coding-agent';
import { SKILL_COMMAND } from '@visor/shared/skills/skill-block';
import { chatHarnessForProgram, terminalMenu } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatHarness, TerminalMenuItem } from '@visor/shared/terminal/terminal-chat';

import type { KnownDirectory } from '~/server/code/directories';
import { homeDirectory } from '~/server/runtime/home';

type Named = { name: string; description: string };

const upToRepo = (cwd: string) => {
  const directories: string[] = [];

  for (let directory = cwd; ; directory = dirname(directory)) {
    directories.push(directory);

    if (existsSync(join(directory, '.git'))) return directories;

    if (dirname(directory) === directory) return [cwd];
  }
};

type PiSkills = {
  loadSkills: typeof loadSkills;
  loadSkillsFromDir: typeof loadSkillsFromDir;
  parseFrontmatter: typeof parseFrontmatter;
};

const skillsIn = (pi: PiSkills, directories: string[]): Named[] =>
  directories.flatMap((dir) => pi.loadSkillsFromDir({ dir, source: 'agent' }).skills);

const described = (pi: PiSkills, file: string) => {
  const text = readFileSync(file, 'utf8');
  const { frontmatter, body } = pi.parseFrontmatter<{ description?: unknown }>(text);

  const line =
    body
      .split('\n')
      .find((item) => item.trim())
      ?.trim() ?? '';

  return typeof frontmatter.description === 'string' ? frontmatter.description : line.slice(0, 120);
};

const markdownIn = (
  pi: PiSkills,
  directories: string[],
  nested: boolean,
  joiner: string,
): Named[] =>
  directories.flatMap((directory) => {
    if (!existsSync(directory)) return [];

    const pattern = new Bun.Glob(nested ? '**/*.md' : '*.md');

    return [...pattern.scanSync({ cwd: directory, followSymlinks: true })].map((path) => ({
      name: path.replace(/\.md$/, '').split('/').join(joiner),
      description: described(pi, join(directory, path)),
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

const READERS: Record<
  TerminalChatHarness,
  (pi: PiSkills, cwd: string, home: string) => TerminalMenuItem[]
> = {
  claude: (pi, cwd, home) => {
    const roots = [home, ...upToRepo(cwd)].map((directory) => join(directory, '.claude'));

    return as('/', [
      ...skillsIn(
        pi,
        roots.map((root) => join(root, 'skills')),
      ),
      ...markdownIn(
        pi,
        roots.map((root) => join(root, 'commands')),
        true,
        ':',
      ),
    ]);
  },
  pi: (pi, cwd, home) => {
    const agentDir = join(home, '.pi', 'agent');
    const own = pi.loadSkills({ cwd, agentDir, skillPaths: [], includeDefaults: true }).skills;

    const shared = skillsIn(
      pi,
      [home, ...upToRepo(cwd)].map((directory) => join(directory, '.agents', 'skills')),
    );

    return [
      ...as(
        '/',
        [...own, ...shared].map(({ name, description }) => ({
          name: `${SKILL_COMMAND}${name}`,
          description,
        })),
      ),
      ...as(
        '/',
        markdownIn(pi, [join(agentDir, 'prompts'), join(cwd, '.pi', 'prompts')], false, '/'),
      ),
    ];
  },
  codex: (pi, cwd, home) =>
    as(
      '$',
      skillsIn(pi, [
        join(home, '.codex', 'skills'),
        ...[home, ...upToRepo(cwd)].map((directory) => join(directory, '.agents', 'skills')),
        ...upToRepo(cwd).map((directory) => join(directory, '.codex', 'skills')),
      ]),
    ),
  opencode: (pi, cwd, home) =>
    as(
      '/',
      markdownIn(
        pi,
        [
          join(home, '.config', 'opencode'),
          ...upToRepo(cwd).map((directory) => join(directory, '.opencode')),
        ].flatMap((directory) => [join(directory, 'command'), join(directory, 'commands')]),
        true,
        '/',
      ),
    ),
  antigravity: () => [],
};

export const paneComposer = async (
  program: string,
  cwd: string | undefined,
  known: KnownDirectory,
) => {
  const harness = chatHarnessForProgram(program);

  return {
    folder: cwd && (await known(cwd)) ? cwd : null,
    skills: harness && cwd ? await readAgentSkills(harness, cwd, homeDirectory()) : [],
  };
};

const readAgentSkills = async (harness: TerminalChatHarness, cwd: string, home: string) => {
  if (harness === 'antigravity') return [];

  const pi = await import('@earendil-works/pi-coding-agent');
  const seen = new Set(terminalMenu(harness).map(({ typed }) => typed));

  return READERS[harness](pi, cwd, home)
    .filter(({ typed }) => !seen.has(typed) && seen.add(typed))
    .sort((first, second) => first.name.localeCompare(second.name));
};
