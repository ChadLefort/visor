import { readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { SKILL_COMMAND } from '@visor/shared/skills/skill-block';
import { chatHarnessForProgram, terminalMenu } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatHarness, TerminalMenuItem } from '@visor/shared/terminal/terminal-chat';

import type { KnownDirectory } from '~/server/code/directories';
import { claudeDirectory, codexDirectory, homeDirectory, piAgentDir } from '~/server/runtime/home';
import { readSkills } from '~/server/skills/catalog';
import { createStampedScanCache } from '~/server/skills/stamped-scan';

type Named = { name: string; description: string };

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

const isDirectory = (path: string) =>
  stat(path).then(
    (entry) => entry.isDirectory(),
    () => false,
  );

const upToRepo = async (cwd: string) => {
  const directories: string[] = [];

  for (let directory = cwd; ; directory = dirname(directory)) {
    directories.push(directory);

    if (await exists(join(directory, '.git'))) return directories;

    if (dirname(directory) === directory) return [cwd];
  }
};

const skillsIn = async (directories: string[]): Promise<Named[]> =>
  (await Promise.all(directories.map((directory) => readSkills(directory, [])))).flat();

const described = async (file: string) => {
  const [{ parseFrontmatter }, text] = await Promise.all([
    import('@earendil-works/pi-coding-agent'),
    readFile(file, 'utf8'),
  ]);

  const { frontmatter, body } = parseFrontmatter<{ description?: unknown }>(text);

  const line =
    body
      .split('\n')
      .find((item) => item.trim())
      ?.trim() ?? '';

  return typeof frontmatter.description === 'string' ? frontmatter.description : line.slice(0, 120);
};

type MarkdownEntry = { path: string; description: string };

const markdownScans = createStampedScanCache<MarkdownEntry[]>();

const scanMarkdownDir = async (directory: string, nested: boolean) => {
  if (!(await isDirectory(directory))) return { value: [] as MarkdownEntry[], files: [] };

  const pattern = new Bun.Glob(nested ? '**/*.md' : '*.md');
  const relativePaths: string[] = [];

  for await (const path of pattern.scan({ cwd: directory, followSymlinks: true })) {
    relativePaths.push(path);
  }

  relativePaths.sort();

  const entries = await Promise.all(
    relativePaths.map(async (path) => {
      const filePath = join(directory, path);

      return { path, filePath, description: await described(filePath) };
    }),
  );

  return {
    value: entries.map(({ path, description }) => ({ path, description })),
    files: entries.map(({ filePath }) => filePath),
  };
};

const markdownIn = async (
  directories: string[],
  nested: boolean,
  joiner: string,
): Promise<Named[]> => {
  const lists = await Promise.all(
    directories.map(async (directory) => {
      const { value } = await markdownScans.read(
        `${directory}\0${nested ? '1' : '0'}`,
        directory,
        () => scanMarkdownDir(directory, nested),
      );

      return value.map(({ path, description }) => ({
        name: path.replace(/\.md$/, '').split('/').join(joiner),
        description,
      }));
    }),
  );

  return lists.flat();
};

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
  (cwd: string, env: NodeJS.ProcessEnv) => Promise<TerminalMenuItem[]>
> = {
  claude: async (cwd, env) => {
    const roots = [
      claudeDirectory(env),
      ...(await upToRepo(cwd)).map((directory) => join(directory, '.claude')),
    ];

    const [skills, commands] = await Promise.all([
      skillsIn(roots.map((root) => join(root, 'skills'))),
      markdownIn(
        roots.map((root) => join(root, 'commands')),
        true,
        ':',
      ),
    ]);

    return as('/', [...skills, ...commands]);
  },
  pi: async (cwd, env) => {
    const agentDir = piAgentDir(env);
    const ancestors = await upToRepo(cwd);

    const [own, shared, prompts] = await Promise.all([
      skillsIn([join(agentDir, 'skills'), join(cwd, '.pi', 'skills')]),
      skillsIn(
        [homeDirectory(env), ...ancestors].map((directory) => join(directory, '.agents', 'skills')),
      ),
      markdownIn([join(agentDir, 'prompts'), join(cwd, '.pi', 'prompts')], false, '/'),
    ]);

    return [
      ...as(
        '/',
        [...own, ...shared].map(({ name, description }) => ({
          name: `${SKILL_COMMAND}${name}`,
          description,
        })),
      ),
      ...as('/', prompts),
    ];
  },
  codex: async (cwd, env) => {
    const ancestors = await upToRepo(cwd);

    return as(
      '$',
      await skillsIn([
        join(codexDirectory(env), 'skills'),
        ...[homeDirectory(env), ...ancestors].map((directory) =>
          join(directory, '.agents', 'skills'),
        ),
        ...ancestors.map((directory) => join(directory, '.codex', 'skills')),
      ]),
    );
  },
  opencode: async (cwd, env) =>
    as(
      '/',
      await markdownIn(
        [
          join(homeDirectory(env), '.config', 'opencode'),
          ...(await upToRepo(cwd)).map((directory) => join(directory, '.opencode')),
        ].flatMap((directory) => [join(directory, 'command'), join(directory, 'commands')]),
        true,
        '/',
      ),
    ),
  antigravity: async () => [],
};

export const paneComposer = async (
  program: string,
  cwd: string | undefined,
  known: KnownDirectory,
  env = process.env,
) => {
  const harness = chatHarnessForProgram(program);

  return {
    folder: cwd && (await known(cwd)) ? cwd : null,
    skills: harness && cwd ? await readAgentSkills(harness, cwd, env) : [],
  };
};

const readAgentSkills = async (
  harness: TerminalChatHarness,
  cwd: string,
  env: NodeJS.ProcessEnv,
) => {
  if (harness === 'antigravity') return [];

  const seen = new Set(terminalMenu(harness).map(({ typed }) => typed));

  return (await READERS[harness](cwd, env))
    .filter(({ typed }) => !seen.has(typed) && seen.add(typed))
    .sort((first, second) => first.name.localeCompare(second.name));
};
