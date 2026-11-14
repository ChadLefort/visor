import { singleQuote } from '@visor/shared/shell-quote';

import { has, spells } from './command-options';
import { gitScripts } from './git-command';
import { type ShellCommand, shellCommands } from './shell';

type Wrapper = {
  /** Its options that take the next word as their value, also last in a bundle like `-nu root`. */
  values?: readonly string[];
  /** The words between its options and what it runs, like timeout's duration. */
  leading?: number;
};

const TIMEOUT: Wrapper = { values: ['-s', '--signal', '-k', '--kill-after'], leading: 1 };

// Words that run the command after them, by name or path, with their options that take a value.
const WRAPPERS: Record<string, Wrapper> = {
  env: { values: ['-u', '--unset', '-C', '--chdir', '-S', '--split-string', '-P'] },
  command: {},
  builtin: {},
  exec: { values: ['-a'] },
  nohup: {},
  time: { values: ['-f', '--format', '-o', '--output'] },
  sudo: {
    values: [
      ...['-u', '--user', '-g', '--group', '-C', '--close-from', '-D', '--chdir', '--host'],
      ...['-p', '--prompt', '-U', '--other-user', '-r', '--role', '-t', '--type'],
      ...['-T', '--command-timeout', '-R', '--chroot'],
    ],
  },
  doas: { values: ['-u', '-C'] },
  nice: { values: ['-n', '--adjustment'] },
  timeout: TIMEOUT,
  gtimeout: TIMEOUT,
  stdbuf: { values: ['-i', '--input', '-o', '--output', '-e', '--error'] },
  xargs: {
    values: [
      ...['-n', '--max-args', '-L', '--max-lines', '-P', '--max-procs', '-I', '-d', '--delimiter'],
      ...['-E', '-s', '--max-chars', '-a', '--arg-file', '--process-slot-var'],
    ],
  },
  ionice: { values: ['-c', '--class', '-n', '--classdata'] },
  chrt: { leading: 1 },
  taskset: { leading: 1 },
  setsid: {},
  caffeinate: { values: ['-t', '-w'] },
  arch: { values: ['-arch', '-d', '-e'] },
  unbuffer: {},
  chronic: {},
  // Other shells' words for the same, in a script of theirs read as bash: zsh's and fish's.
  noglob: {},
  nocorrect: {},
  and: {},
  or: {},
  not: {},
};

export const toolName = (word: string) => word.split('/').at(-1) ?? '';

// Whether a wrapper's option takes the next word: one of its own, a long one by any unique prefix
// without `=value`, or a bundle like `-nu` ending in one. Letters after it would be its value.
const takesValue = (word: string, values: readonly string[]) => {
  if (values.includes(word)) return true;

  if (word.startsWith('--'))
    return (
      !word.includes('=') && values.some((value) => value.startsWith('--') && spells(word, value))
    );

  if (!/^-[a-zA-Z]+$/.test(word)) return false;

  const options = new Set(values);
  const first = [...word.slice(1)].findIndex((letter) => options.has(`-${letter}`));

  return first === word.length - 2;
};

// Past a wrapper's options, and their values, to what it runs.
const pastWrapper = (words: string[], at: number) => {
  const { values = [], leading = 0 } = WRAPPERS[toolName(words[at] ?? '')] ?? {};
  let next = at + 1;

  while (words[next]?.startsWith('-')) {
    const word = words[next]!;

    next += word !== '--' && takesValue(word, values) ? 2 : 1;

    if (word === '--') break;
  }

  return next + leading;
};

export const SHELLS = new Set(['sh', 'bash', 'dash']);

// Shells with syntax bash doesn't share. Their `-c` script runs only when it has none of it, so
// bash reads it the same. PowerShell and the like run anything through plain words, so never.
export const DIALECT_SHELLS = new Set([
  'zsh',
  'ksh',
  'mksh',
  'oksh',
  'yash',
  'fish',
  'csh',
  'tcsh',
  'rc',
]);

export const FOREIGN_SHELLS = new Set(['pwsh', 'powershell', 'nu', 'xonsh', 'elvish']);

// Expansions and substitutions, zsh's glob qualifiers and `=cmd`, fish's `(…)`, nu's `^cmd`,
// escapes, braces and csh's history.
const DIALECT = /[$`(){}\\=!^]/;

// What another shell is handed: a script file, or a plain `-c` script with no other options.
export const dialectProblem = (tool: string, args: string[]) => {
  const [first, script] = args;

  if (!FOREIGN_SHELLS.has(tool) && first !== undefined && !/^[-+]/.test(first)) return undefined;

  if (
    !FOREIGN_SHELLS.has(tool) &&
    /^-[efilx]*c[efilx]*$/.test(first ?? '') &&
    script !== undefined &&
    !DIALECT.test(script)
  )
    return undefined;

  return `${tool}, whose syntax isn't bash`;
};

// A shell's options that take a value, like `bash -o pipefail -c '…'`.
const SHELL_VALUES = new Set(['-o', '+o', '-O', '+O', '--rcfile', '--init-file']);

type ShellInput = { script: string } | 'file' | 'input';

// What a shell runs: the script of `sh -c` or `bash -lc`, a file, or its input, which can be a
// pipe, a heredoc or a here-string.
export const shellInput = (args: string[]): ShellInput => {
  let input = false;

  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;

    if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(arg)) return { script: args[at + 1] ?? '' };

    if (arg === '-') return 'input';

    if (arg === '--') return input || args[at + 1] === undefined ? 'input' : 'file';

    if (SHELL_VALUES.has(arg)) at += 1;
    else if (/^-[a-zA-Z]*[si]/.test(arg)) input = true;
    else if (!/^[-+]/.test(arg)) return input ? 'input' : 'file';
  }

  return 'input';
};

// Where a command's own name sits: past `VAR=1` and wrappers like `env`, `timeout 60` or `xargs`.
export const commandStart = (words: string[]) => {
  let at = 0;

  while (at < words.length) {
    const word = words[at]!;

    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) at += 1;
    else if (Object.hasOwn(WRAPPERS, toolName(word))) at = pastWrapper(words, at);
    else break;
  }

  return at;
};

// The words xargs adds from its input, and find and fd from the files they find, which can't be
// read here.
const XARGS_INPUT = '$(xargs input)';

const FOUND = '$(found)';

// A command's own name and arguments, with what xargs adds after them.
export const commandWords = (words: string[]) => {
  const start = commandStart(words);
  const own = words.slice(start);

  return own.length && words.slice(0, start).some((word) => toolName(word) === 'xargs')
    ? [...own, XARGS_INPUT]
    : own;
};

// A command find or fd runs, as a script, with each file it finds unknown.
const foundScript = (words: string[]) =>
  words.map((word) => singleQuote(word.replace(/\{[/.]*\}/g, FOUND))).join(' ');

const FIND_EXEC = new Set(['-exec', '-execdir', '-ok', '-okdir']);

// The commands of find's `-exec … ;` and `-exec … +`.
const findScripts = (args: string[]) =>
  args.flatMap((arg, at) => {
    if (!FIND_EXEC.has(arg)) return [];

    const end = args.findIndex((word, index) => index > at && (word === ';' || word === '+'));

    return [foundScript(args.slice(at + 1, end === -1 ? undefined : end))];
  });

// fd runs everything after `-x` or `-X`.
const fdScripts = (args: string[]) => {
  const at = args.findIndex(
    (arg) => has([arg], '--exec', '--exec-batch') || /^-[a-zA-Z]*[xX]$/.test(arg),
  );

  return at === -1 ? [] : [foundScript(args.slice(at + 1))];
};

// The scripts a command hands on to run: `sh -c '…'`, `bash -lc '…'`, `eval …`, a trap's action,
// what find and fd run on each file and what git runs itself.
const handedScripts = (words: string[]): string[] => {
  const [name = '', ...args] = commandWords(words);
  const tool = toolName(name);

  if (tool === 'git') return gitScripts([name, ...args]);

  if (SHELLS.has(tool) || DIALECT_SHELLS.has(tool)) {
    const input = shellInput(args);

    return typeof input === 'object' ? [input.script] : [];
  }

  if (name === 'eval') return [args.join(' ')];

  if (name === 'trap') return args.filter((arg) => !arg.startsWith('-')).slice(0, 1);

  if (tool === 'find') return findScripts(args);

  return tool === 'fd' ? fdScripts(args) : [];
};

// A command and every one it nests or hands on, `$(…)` and backticks included.
const expanded =
  (loops: boolean, assigns: boolean) =>
  (command: ShellCommand): ShellCommand[] => [
    command,
    ...command.nested.flatMap(expanded(loops, assigns)),
    ...handedScripts(command.words).flatMap((script) => parsed(script, loops, assigns)),
  ];

// The guard and routing ask about one bash call many times over, so the last script is kept.
let last:
  { script: string; loops: boolean; assigns: boolean; commands: ShellCommand[] } | undefined;

// What a script hands on inherits its IFS, so loop values stop where one sets it. `assigns` binds
// plain assignments too, which only the read-only check asks for.
export const parsed = (script: string, loops = true, assigns = false): ShellCommand[] => {
  if (last?.script === script && last.loops === loops && last.assigns === assigns)
    return last.commands;

  const commands = shellCommands(script, loops, assigns).flatMap(
    expanded(loops && !/\bIFS\b/.test(script), assigns),
  );

  last = { script, loops, assigns, commands };

  return commands;
};

export const commands = (script: string): string[][] => parsed(script).map(({ words }) => words);

// Execution routing uses the same command expansion, without changing the guard's decision.
export const shellCommandWords = (script: string) =>
  commands(script)
    .map(commandWords)
    .filter((words) => words.length > 0);

// Each run of a tool by name, also as a path like /usr/bin/git or nested in a subshell, `sh -c '…'`
// or `eval`. Only the command's name counts, so `rg jira src` or a commit message that mentions git
// push isn't one.
export const invocations = (script: string, tool: string) =>
  commands(script).flatMap((words) => {
    const [name = '', ...args] = commandWords(words);

    return name === tool || name.endsWith(`/${tool}`) ? [[tool, ...args]] : [];
  });
