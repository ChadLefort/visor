import {
  foldersUp,
  inFolder,
  type PackageManager,
  packageManagerFor,
  readPackageJson,
  shellQuote,
} from './test-commands';

const MAKEFILES = ['Makefile', 'makefile', 'GNUmakefile'];
const JUSTFILES = ['justfile', 'Justfile', '.justfile'];
const TASK_FILES = ['package.json', ...MAKEFILES, ...JUSTFILES];

// Not `.PHONY`, a variable's `:=` or a pattern like `%.o`.
const MAKE_TARGET = /^([A-Za-z0-9][\w./-]*)\s*:(?![:=])/;
// Not an `alias` or a setting, whose `:=` has no recipe, or a private `_helper`.
const JUST_RECIPE = /^@?([A-Za-z][\w-]*)(?:\s[^:]*)?:(?!=)/;

const matching = (text: string, pattern: RegExp) => [
  ...new Set(text.split('\n').flatMap((line) => pattern.exec(line)?.[1] ?? [])),
];

/** A Makefile's targets, in the order it gives them. */
export const makeTargets = (text: string) => matching(text, MAKE_TARGET);

/** A justfile's recipes, in the order it gives them. */
export const justRecipes = (text: string) => matching(text, JUST_RECIPE);

/** A package.json's scripts, leaving out anything that isn't one. */
export const packageScripts = (text: string) => {
  const { scripts } = readPackageJson(text);

  if (!scripts || typeof scripts !== 'object') return [];

  return Object.entries(scripts).flatMap(([name, script]) =>
    typeof script === 'string' ? [name] : [],
  );
};

const FILE_COMMANDS: { names: readonly string[]; commands: (text: string) => string[] }[] = [
  {
    names: MAKEFILES,
    commands: (text) => makeTargets(text).map((target) => `make ${shellQuote(target)}`),
  },
  {
    names: JUSTFILES,
    commands: (text) => justRecipes(text).map((recipe) => `just ${shellQuote(recipe)}`),
  },
];

const scriptCommands = (text: string, manager: PackageManager) =>
  packageScripts(text).map((script) => `${manager} run ${shellQuote(script)}`);

/** The commands for what one task file offers, run from where that file is. */
export const taskCommands = (files: ReadonlySet<string>, path: string, text: string) => {
  const name = path.split('/').at(-1) ?? path;
  const folder = path.slice(0, path.length - name.length);

  const commands =
    name === 'package.json'
      ? scriptCommands(text, packageManagerFor(files, path))
      : (FILE_COMMANDS.find(({ names }) => names.includes(name))?.commands(text) ?? []);

  return commands.map((command) => inFolder(folder, command));
};

/** The task files that apply here: those beside this file and up to the project's own. */
export const taskFiles = (files: ReadonlySet<string>, from: string | undefined) => {
  const folders = from ? foldersUp(from) : [''];

  return folders.flatMap((folder) =>
    TASK_FILES.flatMap((name) => (files.has(folder + name) ? [folder + name] : [])),
  );
};
