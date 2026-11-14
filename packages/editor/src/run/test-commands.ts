import { isRecord, record } from '@visor/shared/json-shape';
import { singleQuote } from '@visor/shared/shell-quote';
import escapeStringRegexp from 'escape-string-regexp';

import { testLanguage, type TestName } from './test-names';

const PLAIN = /^[\w@%+=:,./-]+$/;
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
export const shellQuote = (text: string) => {
  if (PLAIN.test(text)) return text;

  if (CONTROL.test(text)) return `$'${[...text].map(ansiEscape).join('')}'`;

  return singleQuote(text);
};

/** A name for a test runner's `-t`, which reads it as a pattern. */
export const namePattern = (names: readonly TestName[]) => {
  const pattern = names
    .map(({ parts }) =>
      parts.map((part) => (part === '*' ? '.*' : escapeStringRegexp(part))).join(''),
    )
    .join(' ');

  // Only this test, not one whose name goes on from it. A group means everything in it.
  return names.at(-1)?.group ? pattern : `${pattern}$`;
};

const LOCKFILES = {
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'package-lock.json': 'npm',
} as const;

export type PackageManager = (typeof LOCKFILES)[keyof typeof LOCKFILES];

const RUN_BINARY: Record<PackageManager, string> = {
  bun: 'bunx',
  pnpm: 'pnpm exec',
  yarn: 'yarn',
  npm: 'npx',
};

/** Each folder from this file's own up to the project's, as a prefix to put names after. */
export const foldersUp = (path: string) => {
  const parts = path.split('/').slice(0, -1);

  return Array.from({ length: parts.length + 1 }, (_, index) =>
    parts.slice(0, parts.length - index).join('/'),
  ).map((folder) => (folder ? `${folder}/` : ''));
};

/** The nearest folder above a file holding one of these names, or nothing if none does. */
const nearestFolder = (files: ReadonlySet<string>, path: string, names: readonly string[]) =>
  foldersUp(path).find((folder) => names.some((name) => files.has(folder + name)));

/** The lockfile's package manager, for this file's nearest one. */
export const packageManagerFor = (files: ReadonlySet<string>, path: string): PackageManager => {
  const folder = nearestFolder(files, path, Object.keys(LOCKFILES));
  const entry = Object.entries(LOCKFILES).find(([name]) => files.has(`${folder ?? ''}${name}`));

  return entry?.[1] ?? 'npm';
};

/** A command that may have to start from a package further in than the project's own folder. */
export const inFolder = (folder: string, command: string) =>
  folder ? `(cd ${shellQuote(folder.slice(0, -1))} && ${command})` : command;

const fromFolder = (folder: string, path: string) => path.slice(folder.length);

type JsRunner = 'bun' | 'vitest' | 'jest';

const CONFIG_EXTENSIONS = ['ts', 'js', 'mts', 'mjs', 'cts', 'cjs', 'json'];

const hasConfig = (files: ReadonlySet<string>, folder: string, name: string) =>
  CONFIG_EXTENSIONS.some((extension) => files.has(`${folder}${name}.config.${extension}`));

/** The fields of a package.json that say how to run things, whatever else it might hold. */
export const readPackageJson = (text: string | undefined) => {
  try {
    const value: unknown = JSON.parse(text ?? '');

    return record(value);
  } catch {
    return {};
  }
};

const fromPackage = (manifest: Record<string, unknown>): JsRunner | undefined => {
  const { dependencies, devDependencies, scripts } = manifest;

  const has = (name: string) =>
    (isRecord(dependencies) && name in dependencies) ||
    (isRecord(devDependencies) && name in devDependencies);

  if (has('vitest')) return 'vitest';

  if (has('jest')) return 'jest';

  const test = isRecord(scripts) ? scripts.test : undefined;

  if (typeof test !== 'string') return undefined;

  if (test.includes('vitest')) return 'vitest';

  if (test.includes('jest')) return 'jest';

  return test.includes('bun test') ? 'bun' : undefined;
};

type JsProject = {
  files: ReadonlySet<string>;
  path: string;
  /** The nearest package's folder, and what its package.json says. */
  folder: string;
  manifest: Record<string, unknown>;
};

const jsRunner = ({ files, folder, manifest }: JsProject, manager: PackageManager) => {
  if (hasConfig(files, folder, 'vitest')) return 'vitest';

  if (hasConfig(files, folder, 'jest')) return 'jest';

  return fromPackage(manifest) ?? (manager === 'bun' ? 'bun' : undefined);
};

const jsCommand = (project: JsProject, names: readonly TestName[] | undefined) => {
  const manager = packageManagerFor(project.files, project.path);
  const runner = jsRunner(project, manager);

  if (!runner) return undefined;

  const file = fromFolder(project.folder, project.path);
  const name = names ? ` -t ${shellQuote(namePattern(names))}` : '';

  const commands: Record<JsRunner, string> = {
    bun: `bun test ${shellQuote(`./${file}`)}${name}`,
    vitest: `${RUN_BINARY[manager]} vitest run ${shellQuote(file)}${name}`,
    jest: `${RUN_BINARY[manager]} jest --runTestsByPath ${shellQuote(file)}${name}`,
  };

  return inFolder(project.folder, commands[runner]);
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
  const folder = nearestFolder(files, path, ['Cargo.toml']);

  if (folder === undefined) return undefined;

  const name = names?.at(-1)?.parts.join('');
  const filter = name ? shellQuote(name) : rustFilter(fromFolder(folder, path));

  return inFolder(folder, filter ? `cargo test ${filter}` : 'cargo test');
};

const PYTHON_ROOTS = ['pyproject.toml', 'pytest.ini', 'tox.ini', 'setup.cfg', 'setup.py'];

const PYTHON_RUNNERS = [
  { lock: 'uv.lock', run: 'uv run ' },
  { lock: 'poetry.lock', run: 'poetry run ' },
];

const pythonCommand = (files: ReadonlySet<string>, path: string, names?: readonly TestName[]) => {
  const folder = nearestFolder(files, path, PYTHON_ROOTS) ?? '';
  const uses = (name: string) => files.has(`${folder}${name}`) || files.has(name);
  const start = PYTHON_RUNNERS.find(({ lock }) => uses(lock))?.run ?? '';
  const target = [fromFolder(folder, path), ...(names ?? []).map(({ parts }) => parts.join(''))];

  return inFolder(folder, `${start}pytest ${shellQuote(target.join('::'))}`);
};

const goCommand = (files: ReadonlySet<string>, path: string, names?: readonly TestName[]) => {
  const folder = nearestFolder(files, path, ['go.mod']);

  if (folder === undefined) return undefined;

  const directory = fromFolder(folder, path).split('/').slice(0, -1).join('/');
  const name = names?.at(-1)?.parts.join('');
  const run = name ? ` -run ${shellQuote(`^${name}$`)}` : '';

  return inFolder(folder, `go test ${shellQuote(directory ? `./${directory}` : '.')}${run}`);
};

/** What the owner's project needs read to choose: its files, and its nearest package.json. */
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
      const folder = nearestFolder(files, path, ['package.json']) ?? '';
      const manifest = readPackageJson(await readText(`${folder}package.json`));

      return jsCommand({ files, path, folder, manifest }, names);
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
