import { declaredPackageManager, LOCKFILES } from '@visor/shared/package-manager/package-manager';
import type { PackageManager } from '@visor/shared/package-manager/package-manager';
import { shellWord } from '@visor/shared/terminal/shell-quote';
import { ObjectOrEmptySchema } from '@visor/shared/wire';
import escapeStringRegexp from 'escape-string-regexp';
import * as z from 'zod/mini';

import { testLanguage } from './test-names';
import type { TestName } from './test-names';

const CONTROL = /\p{Cc}/u;

const ansiEscape = (character: string) => {
  const code = character.charCodeAt(0);

  if (character === '\\' || character === "'") return `\\${character}`;

  return code < 32 || code === 127 ? `\\x${code.toString(16).padStart(2, '0')}` : character;
};

/**
 * Text for a shell to read back exactly. This is typed at a prompt, where a control character would
 * act as a key, like Ctrl-C or Enter, so those are written out in the `$'…'` form.
 */
export const shellQuote = (text: string) =>
  CONTROL.test(text) ? `$'${Array.from(text).map(ansiEscape).join('')}'` : shellWord(text);

const namePattern = (names: readonly TestName[]) => {
  const pattern = names
    .map(({ parts }) =>
      parts.map((part) => (part === '*' ? '.*' : escapeStringRegexp(part))).join(''),
    )
    .join(' ');

  return names.at(-1)?.group ? pattern : `${pattern}$`;
};

const RUN_BINARY: Record<PackageManager, string> = {
  bun: 'bunx',
  pnpm: 'pnpm exec',
  yarn: 'yarn',
  npm: 'npx',
};

export const directoriesUp = (path: string) => {
  const parts = path.split('/').slice(0, -1);

  return Array.from({ length: parts.length + 1 }, (_, index) =>
    parts.slice(0, parts.length - index).join('/'),
  ).map((directory) => (directory ? `${directory}/` : ''));
};

const nearestDirectory = (files: ReadonlySet<string>, path: string, names: readonly string[]) =>
  directoriesUp(path).find((directory) => names.some((name) => files.has(directory + name)));

export const packageManagerFor = (
  files: ReadonlySet<string>,
  path: string,
  manifest: PackageJson,
): PackageManager => {
  const declared = declaredPackageManager(manifest.packageManager);

  if (declared) return declared;

  const lockfiles = LOCKFILES.map(({ file }) => file);
  const directory = nearestDirectory(files, path, lockfiles) ?? '';

  return LOCKFILES.find(({ file }) => files.has(directory + file))?.manager ?? 'npm';
};

export const inDirectory = (directory: string, command: string) =>
  directory ? `(cd ${shellQuote(directory.slice(0, -1))} && ${command})` : command;

const fromDirectory = (directory: string, path: string) => path.slice(directory.length);

type JsRunner = 'bun' | 'vitest' | 'jest';

const CONFIG_EXTENSIONS = ['ts', 'js', 'mts', 'mjs', 'cts', 'cjs', 'json'];

const hasConfig = (files: ReadonlySet<string>, directory: string, name: string) =>
  CONFIG_EXTENSIONS.some((extension) => files.has(`${directory}${name}.config.${extension}`));

const PackageJsonSchema = z.catch(
  z.object({
    dependencies: ObjectOrEmptySchema,
    devDependencies: ObjectOrEmptySchema,
    scripts: ObjectOrEmptySchema,
    packageManager: z.optional(z.unknown()),
  }),
  { dependencies: {}, devDependencies: {}, scripts: {} },
);

type PackageJson = z.output<typeof PackageJsonSchema>;

export const readPackageJson = (text: string | undefined) => {
  try {
    return PackageJsonSchema.parse(JSON.parse(text ?? ''));
  } catch {
    return PackageJsonSchema.parse(undefined);
  }
};

const fromPackage = ({
  dependencies,
  devDependencies,
  scripts,
}: PackageJson): JsRunner | undefined => {
  const has = (name: string) => name in dependencies || name in devDependencies;

  if (has('vitest')) return 'vitest';

  if (has('jest')) return 'jest';

  const { test } = scripts;

  if (typeof test !== 'string') return undefined;

  if (test.includes('vitest')) return 'vitest';

  if (test.includes('jest')) return 'jest';

  return test.includes('bun test') ? 'bun' : undefined;
};

type JsProject = {
  files: ReadonlySet<string>;
  path: string;
  folder: string;
  manifest: PackageJson;
};

const jsRunner = ({ files, folder: directory, manifest }: JsProject, manager: PackageManager) => {
  if (hasConfig(files, directory, 'vitest')) return 'vitest';

  if (hasConfig(files, directory, 'jest')) return 'jest';

  return fromPackage(manifest) ?? (manager === 'bun' ? 'bun' : undefined);
};

const jsCommand = (project: JsProject, names: readonly TestName[] | undefined) => {
  const manager = packageManagerFor(project.files, project.path, project.manifest);
  const runner = jsRunner(project, manager);

  if (!runner) return undefined;

  const file = fromDirectory(project.folder, project.path);
  const name = names ? ` -t ${shellQuote(namePattern(names))}` : '';

  const commands: Record<JsRunner, string> = {
    bun: `bun test ${shellQuote(`./${file}`)}${name}`,
    vitest: `${RUN_BINARY[manager]} vitest run ${shellQuote(file)}${name}`,
    jest: `${RUN_BINARY[manager]} jest --runTestsByPath ${shellQuote(file)}${name}`,
  };

  return inDirectory(project.folder, commands[runner]);
};

const rustFilter = (file: string) => {
  const integration = /^tests\/([^/]+)\.rs$/.exec(file)?.[1];

  if (integration) return `--test ${shellQuote(integration)}`;

  const module = file
    .replace(/^src\//, '')
    .replace(/(?:(?:^|\/)mod|^lib|^main)?\.rs$/, '')
    .replaceAll('/', '::');

  return module ? shellQuote(`${module}::`) : '';
};

const rustCommand = (files: ReadonlySet<string>, path: string, names?: readonly TestName[]) => {
  const directory = nearestDirectory(files, path, ['Cargo.toml']);

  if (directory === undefined) return undefined;

  const name = names?.at(-1)?.parts.join('');
  const filter = name ? shellQuote(name) : rustFilter(fromDirectory(directory, path));

  return inDirectory(directory, filter ? `cargo test ${filter}` : 'cargo test');
};

const PYTHON_ROOTS = ['pyproject.toml', 'pytest.ini', 'tox.ini', 'setup.cfg', 'setup.py'];

const PYTHON_RUNNERS = [
  { lock: 'uv.lock', run: 'uv run ' },
  { lock: 'poetry.lock', run: 'poetry run ' },
];

const pythonCommand = (files: ReadonlySet<string>, path: string, names?: readonly TestName[]) => {
  const directory = nearestDirectory(files, path, PYTHON_ROOTS) ?? '';
  const uses = (name: string) => files.has(`${directory}${name}`) || files.has(name);
  const start = PYTHON_RUNNERS.find(({ lock }) => uses(lock))?.run ?? '';

  const target = [
    fromDirectory(directory, path),
    ...(names ?? []).map(({ parts }) => parts.join('')),
  ];

  return inDirectory(directory, `${start}pytest ${shellQuote(target.join('::'))}`);
};

const goCommand = (files: ReadonlySet<string>, path: string, names?: readonly TestName[]) => {
  const moduleRoot = nearestDirectory(files, path, ['go.mod']);

  if (moduleRoot === undefined) return undefined;

  const directory = fromDirectory(moduleRoot, path).split('/').slice(0, -1).join('/');
  const name = names?.at(-1)?.parts.join('');
  const run = name ? ` -run ${shellQuote(`^${name}$`)}` : '';

  return inDirectory(moduleRoot, `go test ${shellQuote(directory ? `./${directory}` : '.')}${run}`);
};

export type TestProject = {
  files: ReadonlySet<string>;
  path: string;
  readText: (path: string) => Promise<string | undefined>;
};

/**
 * The command for one test, or the whole file with no names. Nothing if this project doesn't say
 * how it runs tests: guessing could run something else, or fetch a runner it doesn't use.
 */
export const testCommand = async (
  { files, path, readText }: TestProject,
  names?: readonly TestName[],
) => {
  switch (testLanguage(path)) {
    case 'js': {
      const directory = nearestDirectory(files, path, ['package.json']) ?? '';
      const manifest = readPackageJson(await readText(`${directory}package.json`));

      return jsCommand({ files, path, folder: directory, manifest }, names);
    }
    case 'rust':
      return rustCommand(files, path, names);
    case 'python':
      return pythonCommand(files, path, names);
    case 'go':
      return goCommand(files, path, names);
    default:
      return undefined;
  }
};
