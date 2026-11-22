import { tmpdir } from 'node:os';
import { isAbsolute } from 'node:path';

import { contains } from '@visor/shared/paths.node';

import {
  dynamic,
  expands,
  JIRA_READS,
  jiraCommand,
  jiraHelp,
  unreadable,
} from './command-analysis';
import { has, plainWords, setsShort, spells } from './command-options';
import { GIT_SUBCOMMANDS, gitCommand } from './git-command';
import { evaluatesValues, type ShellCommand } from './shell';
import { parsed, toolName } from './shell-execution';

type SedReader = { script: string; at: number };

const peek = (reader: SedReader) => reader.script[reader.at] ?? '';

// Past a regex or replacement and the delimiter that closes it, escapes included.
const pastDelimiter = (reader: SedReader, delimiter: string) => {
  while (reader.at < reader.script.length) {
    const char = peek(reader);

    reader.at += char === '\\' ? 2 : 1;

    if (char === delimiter) return true;
  }

  return false;
};

// A line number, `$`, `first~step`, `+N`, or a regex as `/re/` or `\%re%`.
const pastAddress = (reader: SedReader) => {
  if (peek(reader) !== '/' && peek(reader) !== '\\') {
    while (/[\d$~+]/.test(peek(reader))) reader.at += 1;

    return true;
  }

  const delimiter = peek(reader) === '/' ? '/' : (reader.script[reader.at + 1] ?? '');

  reader.at += peek(reader) === '/' ? 1 : 2;

  if (!delimiter || !pastDelimiter(reader, delimiter)) return false;

  while (/[IM]/.test(peek(reader))) reader.at += 1;

  return true;
};

// `s` and `y`, with their two parts; `s` mustn't end in the `e` flag, which runs the result, or
// `w`, which writes it.
const pastTransform = (reader: SedReader, command: string) => {
  const delimiter = peek(reader);

  if (!delimiter || delimiter === '\n' || delimiter === '\\') return false;

  reader.at += 1;

  if (!pastDelimiter(reader, delimiter) || !pastDelimiter(reader, delimiter)) return false;

  if (command === 'y') return true;

  while (/[gpiImM\d]/.test(peek(reader))) reader.at += 1;

  return !/[ewW]/.test(peek(reader));
};

// Commands that only read, some with a number like `q5`, and those followed by text, a label or a
// file to read, up to the end of the command. `w`, `W` and `e` write or run, and anything unknown
// counts as writing too.
const SED_READS = '=dDgGhHlnNpPqQxzF';

const SED_TEXT = 'aicrRbtT:#v';

const pastCommand = (reader: SedReader) => {
  if (!pastAddress(reader)) return false;

  while (/\s/.test(peek(reader))) reader.at += 1;

  if (peek(reader) === ',') {
    reader.at += 1;

    while (/\s/.test(peek(reader))) reader.at += 1;

    if (!pastAddress(reader)) return false;
  }

  while (/[\s!]/.test(peek(reader))) reader.at += 1;

  const command = peek(reader);

  reader.at += 1;

  if (command === 's' || command === 'y') return pastTransform(reader, command);

  if (command === '{' || command === '') return true;

  if (SED_READS.includes(command)) {
    while (/\d/.test(peek(reader))) reader.at += 1;

    return true;
  }

  if (!SED_TEXT.includes(command)) return false;

  while (reader.at < reader.script.length && !/[;\n]/.test(peek(reader))) reader.at += 1;

  return true;
};

const sedScriptReads = (script: string) => {
  const reader = { script, at: 0 };

  while (reader.at < script.length) {
    if (/[\s;}]/.test(peek(reader))) reader.at += 1;
    else if (!pastCommand(reader)) return false;
  }

  return true;
};

// sed's scripts: each `-e` and `--expression`, or else its first word that isn't an option.
// `-l` and `--line-length` take a number.
const sedScripts = (args: string[]) => {
  const scripts: string[] = [];
  const words: string[] = [];

  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;
    const long = arg.startsWith('--') ? (arg.split('=')[0] ?? '') : '';
    const letters = long ? '' : (/^-([a-zA-Z]+.*)$/.exec(arg)?.[1] ?? '');
    const option = [...letters].findIndex((char) => char === 'e' || char === 'l');
    const script = spells(long, '--expression') || letters[option] === 'e';
    let value = letters.slice(option + 1);

    if (long) value = arg.slice(long.length + 1);

    if (!long && !letters && arg !== '--') words.push(arg);

    if (!script && !spells(long, '--line-length') && option === -1) continue;

    if (!value) {
      at += 1;
      value = args[at] ?? '';
    }

    if (script) scripts.push(value);
  }

  return scripts.length ? scripts : words.slice(0, 1);
};

// sed reads unless it edits in place, with `-i`, `-ni`, `-i.bak`, macOS's `-I` or `--in-place`,
// reads its script from a file, `-f`, which can't be checked here, or has a script that writes.
const sedReads = (args: string[]) =>
  !has(args, '--in-place', '--file') &&
  !args.some((arg) => /^-[a-zA-Z]*[iIf]/.test(arg)) &&
  sedScripts(args).every(sedScriptReads);

const BRANCH_CHANGES = ['-d', '-D', '-m', '-M', '-c', '-C', '-u', '-f', '--delete', '--move'];

const BRANCH_QUERIES = ['--list', '-l', '--contains', '--no-contains', '--merged', '--no-merged'];

// `git branch` lists; with a name and no query option it would create one.
const branchLists = (args: string[]) =>
  !has(args, ...BRANCH_CHANGES, '--copy', '--force', '--set-upstream-to', '--unset-upstream') &&
  !has(args, '--edit-description') &&
  (args.every((arg) => arg.startsWith('-')) || has(args, ...BRANCH_QUERIES, '--points-at'));

// `git remote`, and `show` or `get-url` for one remote, with or without `-v`: the action comes
// after it, so `git remote -v add` still adds.
const remoteLists = (args: string[]) => {
  const [action, ...rest] = args.filter((arg) => arg !== '-v' && arg !== '--verbose');

  return (
    action === undefined ||
    (['show', 'get-url'].includes(action) && rest.filter((arg) => !arg.startsWith('-')).length <= 1)
  );
};

/**
 * What makes a known command more than a read, as the end of a sentence about it, like "can write
 * or run a program with -o". It names Visor's own spelling of an option, never an argument, so a
 * refusal can't repeat a file's contents or a secret.
 */
type Check = (args: string[]) => string | undefined;

const READS: Check = () => undefined;

const NOT_KNOWN = 'isn’t known to only read';

const CAN_WRITE = 'can write with the arguments given';

const RUNTIME =
  'has an argument only known when it runs, like a variable, and that could be an option that writes';

const writesWith = (option: string) => `can write or run a program with ${option}`;

// A yes-or-no check, as a reason.
const unless =
  (reads: (args: string[]) => boolean, reason = CAN_WRITE): Check =>
  (args) =>
    reads(args) ? undefined : reason;

// The first of a tool's options that writes or runs a program, as Visor spells it: a long one by
// any prefix, a short one alone, bundled or with its value attached. `values` are the short options
// whose value could hold the letter.
const writingOption =
  (longs: readonly string[], shorts = '', values = ''): Check =>
  (args) => {
    const long = longs.find((option) => has(args, option));
    const short = [...shorts].find((letter) => setsShort(args, letter, values));

    if (long) return writesWith(long);

    return short ? writesWith(`-${short}`) : undefined;
  };

/**
 * A tool's grammar: its flags, the options that take the next word or an attached value, and the
 * ones whose value can only be attached. With `stops`, its first operand is a command it runs.
 */
type Grammar = {
  flags?: readonly string[];
  values?: readonly string[];
  attached?: readonly string[];
  stops?: boolean;
};

type Arguments = { options: string[]; operands: string[] };

// The options one word gives and how many words they take, or undefined for one the grammar
// doesn't name, which could do anything.
const longOption = (arg: string, { flags = [], values = [], attached = [] }: Grammar) => {
  const [name = ''] = arg.split('=');
  const valued = arg.includes('=');

  if (flags.includes(name) && !valued) return { names: [name], width: 1 };

  if (attached.includes(name)) return { names: [name], width: 1 };

  return values.includes(name) ? { names: [name], width: valued ? 1 : 2 } : undefined;
};

const shortOptions = (arg: string, { flags = [], values = [], attached = [] }: Grammar) => {
  const names: string[] = [];

  for (let at = 1; at < arg.length; at += 1) {
    const name = `-${arg[at]}`;

    names.push(name);

    if (values.includes(name)) return { names, width: at === arg.length - 1 ? 2 : 1 };

    if (attached.includes(name)) return { names, width: 1 };

    if (!flags.includes(name)) return undefined;
  }

  return { names, width: 1 };
};

// A tool's options and operands as its grammar reads them, or undefined at an option it doesn't
// know. Prefixes of long options aren't read, so `--lis` counts as unknown.
const readArgs = (args: string[], grammar: Grammar): Arguments | undefined => {
  const options: string[] = [];
  const operands: string[] = [];

  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;

    if (arg === '--') return { options, operands: [...operands, ...args.slice(at + 1)] };

    if (!arg.startsWith('-') || arg === '-') {
      if (grammar.stops) return { options, operands: args.slice(at) };

      operands.push(arg);
      continue;
    }

    const read = arg.startsWith('--') ? longOption(arg, grammar) : shortOptions(arg, grammar);

    if (!read) return undefined;

    options.push(...read.names);
    at += read.width - 1;
  }

  return { options, operands };
};

const TAG_LIST: Grammar = {
  flags: ['-l', '--list', '-i', '--ignore-case', '--no-column', '--omit-empty'],
  values: ['--points-at', '--sort', '--format'],
  // Each may name a commit, which in list mode is read like a pattern.
  attached: ['-n', '--color', '--column', '--contains', '--no-contains', '--merged', '--no-merged'],
};

const TAG_LISTS = new Set(['-l', '--list', '-n', '--points-at', '--contains', '--no-contains']);

// `git tag` lists with no names or in list mode; a name and nothing else creates a tag.
const tagLists: Check = (args) => {
  const read = readArgs(args, TAG_LIST);
  const lists = read?.options.some((option) => TAG_LISTS.has(option) || /merged$/.test(option));

  return read && (!read.operands.length || lists) ? undefined : CAN_WRITE;
};

// `git symbolic-ref` with one name reads it; with two, or -d, it writes one.
const symbolicRefReads: Check = (args) =>
  writingOption(['--delete', '-m'], 'd')(args) ??
  (readArgs(args, { flags: ['-q', '--quiet', '--short', '--recurse', '--no-recurse'] })?.operands
    .length === 1
    ? undefined
    : CAN_WRITE);

const CONFIG_READS = [
  ...['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--get-color', '--get-colorbool'],
  ...['-l', '--list'],
];

const CONFIG_READ: Grammar = {
  flags: [
    ...['--global', '--system', '--local', '--worktree', '--show-origin', '--show-scope'],
    ...['--name-only', '-z', '--null', '--bool', '--int', '--bool-or-int', '--path'],
    ...['--expiry-date', '--no-type', '--includes', '--no-includes', '--all', '--regexp'],
    ...['--fixed-value', ...CONFIG_READS],
  ],
  values: ['-f', '--file', '--blob', '--type', '--default', '--value', '--url'],
};

const CONFIG_COMMANDS = new Set(['get', 'set', 'unset', 'list', 'edit']);

// `git config` reads with --get, --list and their kin, `get` and `list`, or a single key; with
// anything else, like a key and a value, --unset or --edit, it changes the config.
const configReads: Check = (args) => {
  const read = readArgs(args, CONFIG_READ);
  const [first = '', ...rest] = read?.operands ?? [];

  if (!read) return CAN_WRITE;

  return read.options.some((option) => CONFIG_READS.includes(option)) ||
    ['get', 'list'].includes(first) ||
    (first && !rest.length && !CONFIG_COMMANDS.has(first) && !first.includes('-section'))
    ? undefined
    : CAN_WRITE;
};

// Only the actions named: `git stash` alone stashes, and `git worktree` adds, moves and prunes.
const action =
  (...reads: string[]): Check =>
  ([first = '']) =>
    reads.includes(first) ? undefined : CAN_WRITE;

const GIT_READS: Record<string, Check> = {
  blame: READS,
  branch: unless(branchLists),
  // --filters runs the smudge filters, like Git LFS, which can download and write.
  'cat-file': writingOption(['--filters']),
  config: configReads,
  describe: READS,
  diff: READS,
  'diff-tree': READS,
  // -O opens matches in a pager command.
  grep: writingOption(['--open-files-in-pager'], 'O', 'efABCm'),
  log: READS,
  'ls-files': READS,
  'ls-tree': READS,
  'merge-base': READS,
  remote: unless(remoteLists),
  'rev-list': READS,
  'rev-parse': READS,
  show: READS,
  'show-ref': READS,
  stash: action('list', 'show'),
  status: READS,
  'symbolic-ref': symbolicRefReads,
  tag: tagLists,
  worktree: action('list'),
};

// --output writes a file from diff, log, show and the plumbing that shares their options, and
// --ext-diff and --textconv run the programs a config names. `--text` is an option of its own.
const gitWrites = (args: string[]) =>
  writingOption(['--output', '--ext-diff', '--textconv'])(args.filter((arg) => arg !== '--text'));

const GIT_OPTIONS = 'has an option before its subcommand that can make git run a program';

const gitReason = (words: string[]) => {
  const { subcommand = '', args, plain } = gitCommand(words);

  if (!plain) return GIT_OPTIONS;

  if (!Object.hasOwn(GIT_READS, subcommand)) return NOT_KNOWN;

  return GIT_READS[subcommand]?.(args) ?? gitWrites(args);
};

const CLI_READS: Record<string, Record<string, readonly string[] | null>> = {
  gh: {
    pr: ['view', 'list', 'status', 'diff', 'checks'],
    issue: ['view', 'list', 'status'],
    repo: ['view', 'list'],
    run: ['view', 'list', 'watch'],
    search: null,
  },
  jira: { ...JIRA_READS, open: null, me: null },
};

const readVerb = (verbs: readonly string[] | null | undefined, verb: string) =>
  verbs === null || Boolean(verb && verbs?.includes(verb));

const cliReads = (words: string[]) => {
  if (words[0] === 'jira') {
    const jira = jiraCommand(words);

    return jiraHelp(jira) || readVerb(CLI_READS.jira?.[jira.group], jira.verb);
  }

  const [command = '', group = '', verb = ''] = words;

  return readVerb(CLI_READS[command]?.[group], verb);
};

const GH_API_VALUES = new Set([
  '--method',
  '--header',
  '--hostname',
  '--jq',
  '--preview',
  '--template',
  '-X',
  '-H',
  '-q',
  '-p',
  '-t',
]);

const GH_API_FLAGS = new Set([
  '--include',
  '--paginate',
  '--silent',
  '--slurp',
  '--verbose',
  '--help',
  '--allow-escape-sequences',
]);

// gh defaults to POST with fields or input; GraphQL can carry writes even in the URL.
const ghApiReads = (args: string[]) => {
  let endpoint: string | undefined;

  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;

    if (!arg.startsWith('-')) {
      if (endpoint !== undefined) return false;

      endpoint = arg;
      continue;
    }

    if (GH_API_FLAGS.has(arg) || /^-i+$/.test(arg)) continue;

    const long = /^(--[\w-]+)(?:=([\s\S]*))?$/.exec(arg);
    const short = /^-i*([XHqpt])=?([\s\S]*)$/.exec(arg);
    const name = long?.[1] ?? (short ? `-${short[1]}` : '');
    const inline = long ? long[2] : short?.[2] || undefined;

    if (!name || !GH_API_VALUES.has(name)) return false;

    const value = inline ?? args[++at];

    if (!value || value.startsWith('-')) return false;

    if ((name === '-X' || name === '--method') && value !== 'GET') return false;
  }

  if (!endpoint) return false;

  try {
    const path = decodeURIComponent(endpoint).split(/[?#]/)[0] ?? '';

    return !/(?:^|\/)graphql\/*$/i.test(path);
  } catch {
    return false;
  }
};

const DOCKER_VALUES = new Set(['-c', '--context', '--config', '-H', '--host', '-l', '--log-level']);

// `docker ps` and its `container ls` spellings list containers and change nothing.
const dockerReads = (args: string[]) => {
  const [command = '', sub = ''] = plainWords(args, DOCKER_VALUES);

  return command === 'ps' || (command === 'container' && ['ls', 'list', 'ps'].includes(sub));
};

// psql's short options that take a value, last in a bundle like `-Atc`, and its long ones.
const PSQL_SHORT = /^-[a-zA-Z0-9]*?([cdfvLoFRPThpU])([\s\S]*)$/;

const PSQL_LONG = new Set([
  'command',
  'dbname',
  'file',
  'set',
  'variable',
  'log-file',
  'output',
  'field-separator',
  'record-separator',
  'pset',
  'table-attr',
  'host',
  'port',
  'username',
]);

// psql's options as name and value, its short letters standing for themselves.
const psqlOptions = (args: string[]) => {
  const options: [string, string][] = [];

  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? '';
    const long = /^--([\w-]+)(?:=([\s\S]*))?$/.exec(arg);
    const short = long ? undefined : PSQL_SHORT.exec(arg);
    const name = long?.[1] ?? short?.[1];
    const inline = long ? long[2] : short?.[2] || undefined;

    if (!name) continue;

    const takes = inline === undefined && (Boolean(short) || PSQL_LONG.has(name));

    options.push([name, inline ?? (takes ? (args[at + 1] ?? '') : '')]);

    if (takes) at += 1;
  }

  return options;
};

// A query that only reads: SELECT and its kin with no word that writes, or one describe command.
const PSQL_DESCRIBE = /^\s*\\(?:d[\w+]*|l\+?)(?:[ \t]+[^\\\n;]*)?$/;

const PSQL_READ = /^\s*(?:select|with|explain|show|table|values)\b/i;

const PSQL_WRITES =
  /\\|\b(?:insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|copy|vacuum|reindex|cluster|comment|lock|call|do|refresh|reset|prepare|execute|discard|import|load|notify|listen|security|into)\b|pg_terminate_backend|pg_cancel_backend|setval|nextval|lo_import|lo_export|dblink|pg_write|pg_file/i;

const readQuery = (query: string) =>
  PSQL_DESCRIBE.test(query) || (PSQL_READ.test(query) && !PSQL_WRITES.test(query));

// psql given only queries that read, with no script, output file or log to write.
const psqlReads = (args: string[]) => {
  const options = psqlOptions(args);

  const queries = options.flatMap(([name, value]) =>
    ['c', 'command'].includes(name) ? [value] : [],
  );

  return (
    queries.length > 0 &&
    queries.every(readQuery) &&
    !options.some(([name]) => ['f', 'file', 'o', 'output', 'L', 'log-file'].includes(name))
  );
};

const DATE: Grammar = {
  flags: ['-u', '--utc', '--universal', '-R', '--rfc-email', '-j', '--debug'],
  values: ['-d', '--date', '-r', '--reference', '-v', '-f', '--file', '-z'],
  attached: ['-I', '--iso-8601', '--rfc-3339'],
};

// date prints the time, or with -s, --set or an operand that isn't a `+format` sets the clock;
// macOS's -j keeps an operand from setting it.
const dateReads: Check = (args) => {
  const read = readArgs(args, DATE);

  if (!read) return writingOption(['--set'], 's', 'drvfz')(args) ?? CAN_WRITE;

  return read.options.includes('-j') || read.operands.every((operand) => operand.startsWith('+'))
    ? undefined
    : CAN_WRITE;
};

const READ_ONLY: Record<string, Check> = {
  ':': READS,
  basename: READS,
  break: READS,
  cat: READS,
  cd: READS,
  column: READS,
  comm: READS,
  continue: READS,
  cut: READS,
  date: dateReads,
  diff: READS,
  docker: unless(dockerReads, NOT_KNOWN),
  dirname: READS,
  du: READS,
  echo: READS,
  false: READS,
  fd: writingOption(['--exec', '--exec-batch'], 'xX'),
  // -C compiles a magic file.
  file: writingOption(['--compile'], 'C', 'mfFeP'),
  find: writingOption([
    ...['-delete', '-exec', '-execdir', '-ok', '-okdir'],
    ...['-fprint', '-fprint0', '-fprintf', '-fls'],
  ]),
  grep: READS,
  head: READS,
  jq: READS,
  ls: READS,
  nl: READS,
  psql: unless(psqlReads),
  pwd: READS,
  readlink: READS,
  realpath: READS,
  // --pre runs a command on every file.
  rg: writingOption(['--pre']),
  sed: unless(sedReads),
  shasum: READS,
  // --compress-program runs a program on its temporary files.
  sort: writingOption(['--output', '--compress-program'], 'o', 'ktST'),
  stat: READS,
  tac: READS,
  tail: READS,
  tr: READS,
  // -R runs tree again in every folder with `-o 00Tree.html`.
  tree: writingOption(['--output'], 'oR', 'LPIHT'),
  true: READS,
  uniq: unless((args) => args.filter((arg) => !arg.startsWith('-')).length < 2),
  wc: READS,
  which: READS,
};

// Options that make curl write a file of its own.
const CURL_WRITES =
  /^-[a-zA-Z]*[oOcDK]|^--(?:output|remote-name|dump-header|cookie-jar|trace|stderr|libcurl|hsts|alt-svc|etag-save|config|create-dirs)/;

// What makes curl send something rather than only fetch.
const CURL_SENDS = /^-[a-zA-Z]*[XdFTK]|^--(?:request|data|form|json|upload-file|config)/;

// A GET that writes no file. A variable is fine in its URL when it's quoted and doesn't start the
// word, so it can't split off or turn into an option like `-X POST`.
const curlReads = (args: string[], split: boolean) =>
  !args.some((arg) => CURL_SENDS.test(arg) || CURL_WRITES.test(arg)) &&
  !(args.some(expands) && (split || args.some((arg) => /^[$`]/.test(arg))));

// test's -v and -R read a variable's name, and bash evaluates a subscript in it, so
// `test -v 'a[$(touch x)]'` runs touch.
const TEST_EVALUATES = ['-v', '-R'];

// test and `[` decide by their words' positions: one word is a test that it isn't empty, two are
// an operator and its operand, three are an operand, an operator and an operand. A word only known
// when it runs is fine in an operand's place, but elsewhere it could be -v, as could any word once
// a variable splits or a pattern matches several files.
const testReason = ({ words: [name], runtime, splits }: ShellCommand, args: string[]) => {
  const operands = name === '[' && args.at(-1) === ']' ? args.slice(0, -1) : args;
  const evaluates = TEST_EVALUATES.find((option) => operands.includes(option));

  if (evaluates) return writesWith(evaluates);

  if (!runtime) return undefined;

  if (splits || operands.some((word) => dynamic(word) && !expands(word))) return RUNTIME;

  const known = (at: number) => !dynamic(operands[at] ?? '');
  const count = operands.length;

  return count <= 1 || (count === 2 && known(0)) || (count === 3 && known(1)) ? undefined : RUNTIME;
};

// bash's printf sets a variable with -v, which has to come first.
const printfReason = ({ runtime }: ShellCommand, [first = '']: string[]) => {
  if (first.startsWith('-v')) return writesWith('-v');

  if (first.startsWith('-') && first !== '--') return CAN_WRITE;

  return expands(first) || (runtime && dynamic(first)) ? RUNTIME : undefined;
};

// Commands whose check needs more than their arguments.
const COMMAND_CHECKS: Record<
  string,
  (command: ShellCommand, args: string[]) => string | undefined
> = {
  '[': testReason,
  curl: ({ splits }, args) => (curlReads(args, splits) ? undefined : CAN_WRITE),
  gh: ({ runtime }, args) => {
    if (args[0] === 'api') return !runtime && ghApiReads(args.slice(1)) ? undefined : CAN_WRITE;

    return cliReads(['gh', ...args]) ? undefined : NOT_KNOWN;
  },
  git: (_, args) => gitReason(['git', ...args]),
  jira: (_, args) => (cliReads(['jira', ...args]) ? undefined : NOT_KNOWN),
  printf: printfReason,
  test: testReason,
};

// Tools whose options decide whether they write, so an argument only known when it runs, like
// `"$flag"` or an unquoted pattern, could be one that does.
const OPTIONS_DECIDE = new Set([
  'date',
  'docker',
  'env',
  'fd',
  'file',
  'find',
  'git',
  'psql',
  'rg',
  'sed',
  'sort',
  'tree',
  'uniq',
  'xargs',
]);

/** A command the read-only check refused, and the end of a sentence saying why. */
type Refused = { words: readonly string[]; reason: string };

const refusedAs = (words: readonly string[], reason: string | undefined) =>
  reason === undefined ? undefined : { words, reason };

const programReason = (command: ShellCommand, name: string, args: string[]) => {
  if (command.runtime && OPTIONS_DECIDE.has(name)) return RUNTIME;

  if (Object.hasOwn(COMMAND_CHECKS, name)) return COMMAND_CHECKS[name]?.(command, args);

  return Object.hasOwn(READ_ONLY, name) ? READ_ONLY[name]?.(args) : NOT_KNOWN;
};

// env's options before the command it runs, which it gives its `NAME=value` words. -S splits a
// string into a command and -P finds it on another path, so they aren't here.
const ENV: Grammar = {
  flags: ['-i', '--ignore-environment', '-0', '--null', '-v', '--debug'],
  values: ['-u', '--unset', '-C', '--chdir'],
  stops: true,
};

// xargs' options before the command it runs, `echo` when it names none. --process-slot-var sets a
// variable of the owner's choosing, like PATH, and -o and -p need a terminal.
const XARGS: Grammar = {
  flags: ['-0', '--null', '-r', '--no-run-if-empty', '-t', '--verbose', '-x', '--exit'],
  values: [
    ...['-d', '--delimiter', '-n', '--max-args', '-L', '--max-lines', '-P', '--max-procs'],
    ...['-I', '-J', '-R', '-E', '-s', '--max-chars', '-a', '--arg-file'],
  ],
  attached: ['-i', '--replace', '-e', '--eof', '-l'],
  stops: true,
};

// What xargs adds to the command it runs, from its input, which could be any words.
const XARGS_INPUT = '$(xargs input)';

// A command by its own name. env runs its command with the variables it sets, and xargs with the
// words it reads, which are only known when it runs.
const programRefusal = (command: ShellCommand): Refused | undefined => {
  const [name = '', ...args] = command.words;

  if (!name) return undefined;

  if (command.runtime && OPTIONS_DECIDE.has(name)) return { words: command.words, reason: RUNTIME };

  if (name === 'env') {
    const read = readArgs(args, ENV);

    return read
      ? commandRefusal({ ...command, words: read.operands })
      : refusedAs(['env'], CAN_WRITE);
  }

  if (name === 'xargs') {
    const read = readArgs(args, XARGS);
    const [runs = 'echo', ...rest] = read?.operands ?? [];
    const words = [runs, ...rest, XARGS_INPUT];

    if (!read) return refusedAs(['xargs'], CAN_WRITE);

    return programRefusal({ ...command, words, runtime: true, splits: true });
  }

  return refusedAs(command.words, programReason(command, name, args));
};

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=/;

// zsh's lowercase arrays that mirror PATH and its kin.
const SHELL_PATHS = new Set(['path', 'cdpath', 'fpath', 'manpath', 'module_path', 'mailpath']);

// Capitalised variables that only choose colours, a time zone or a database connection.
const HARMLESS = new Set([
  ...['NO_COLOR', 'FORCE_COLOR', 'CLICOLOR', 'CLICOLOR_FORCE', 'COLUMNS', 'TZ'],
  ...['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE', 'PGAPPNAME'],
  ...['GIT_TERMINAL_PROMPT', 'GIT_OPTIONAL_LOCKS'],
]);

// A locale names files the system reads, so it's a plain name like `C` or `en_US.UTF-8`.
const LOCALES = new Set(['LANG', 'LC_ALL', 'LC_CTYPE', 'LC_COLLATE', 'LC_MESSAGES', 'LC_TIME']);

// A pager of `cat`, or none, pages nothing.
const PAGERS = new Set(['PAGER', 'GIT_PAGER']);

// Programs read their settings from capitalised variables like PATH, HOME, GIT_DIR, PAGER or
// LD_PRELOAD, so only a name with a lowercase letter, or one known to be harmless, is trusted not
// to change what a command runs. Even set alone, a variable already exported changes what runs
// after it.
const changesCommands = (word: string) => {
  const [, name = '', value = ''] = /^(\w+)=([\s\S]*)$/.exec(word) ?? [];

  if (/[a-z]/.test(name)) return SHELL_PATHS.has(name);

  if (LOCALES.has(name)) return !/^[\w.@-]*$/.test(value);

  return PAGERS.has(name) ? !['', 'cat'].includes(value) : !HARMLESS.has(name);
};

const TRUSTED_NAMES = 'only variables with a lowercase letter in their name are trusted';

// A command past its `NAME=value` words.
const commandRefusal = (command: ShellCommand): Refused | undefined => {
  const start = command.words.findIndex((word) => !ASSIGNMENT.test(word));
  const assignments = command.words.slice(0, start === -1 ? undefined : start);
  const [, name = ''] = ASSIGNMENT.exec(assignments.find(changesCommands) ?? '') ?? [];

  if (name)
    return {
      words: [],
      reason: `sets ${name.length > 40 ? 'a variable' : name}, which can change what commands run: ${TRUSTED_NAMES}`,
    };

  return programRefusal({ ...command, words: command.words.slice(assignments.length) });
};

// Output redirected anywhere but /dev/null or the temporary folder, where edits may go too, writes
// a file; `2>&1` and `>&2` write none. A target with a variable or substitution could lead anywhere.
const writesFile = (target: string) =>
  target !== '/dev/null' &&
  !(
    !expands(target) &&
    isAbsolute(target) &&
    (contains(tmpdir(), target) || contains('/tmp', target))
  );

const REDIRECT = 'writes a file through a redirect outside the temporary folder';

// The first word of a refused command, and of the tools that take one, the words that say what
// it does, like `bun install` or `git stash`; never what comes after, which could be anything.
const SUBCOMMAND_TOOLS: Record<string, number> = {
  brew: 1,
  bun: 1,
  cargo: 1,
  docker: 1,
  gh: 2,
  go: 1,
  jira: 2,
  kubectl: 1,
  npm: 1,
  pnpm: 1,
  uv: 1,
  yarn: 1,
};

const PROGRAM = /^(?:\[|[\w.+-]{1,40})$/;

const SUBCOMMAND = /^[a-z][a-z-]{0,23}$/;

const label = (words: readonly string[]) => {
  const [name = '', ...args] = words;
  const tool = toolName(name);

  // xargs runs a `NAME=value` word as a command's name, which is no program's.
  if (name.includes('=') || !PROGRAM.test(tool)) return undefined;

  if (tool === 'git') {
    const { subcommand = '' } = gitCommand([...words]);

    return GIT_SUBCOMMANDS.has(subcommand) ? `git ${subcommand}` : 'git';
  }

  const shown = args.slice(0, SUBCOMMAND_TOOLS[tool] ?? 0);
  const plain = shown.findIndex((arg) => !SUBCOMMAND.test(arg));

  return [tool, ...shown.slice(0, plain === -1 ? undefined : plain)].join(' ');
};

const sentence = ({ words, reason }: Refused) => {
  const name = label(words);

  return `Visor refused ${name ? `\`${name}\`` : 'the command'}, which ${reason}.`;
};

const EVALUATES =
  'Visor refused the command, which uses arithmetic, a subscript or an indirect expansion, where bash can run a command hidden in a value.';

/**
 * Why a read-only stage counts a script as a change, naming the first command it can't trust and
 * why; undefined when every command only reads. It names a program and the words that say what it
 * does, and an option as Visor spells it, but never an argument, which could be a file's contents or
 * a secret. A `$(…)` is a command like any other, so it's fine when it reads too.
 */
export const readOnlyRefusal = (script: string) => {
  const problem = unreadable(script);

  if (problem) return `Visor can’t check the command, which uses ${problem}.`;

  if (evaluatesValues(script)) return EVALUATES;

  for (const command of parsed(script, true, true)) {
    const assignments = command.words.findIndex((word) => !ASSIGNMENT.test(word));
    const words = command.words.slice(assignments === -1 ? command.words.length : assignments);

    const refused = command.targets.some(writesFile)
      ? { words, reason: REDIRECT }
      : commandRefusal(command);

    if (refused) return sentence(refused);
  }

  return undefined;
};

export const readOnlyCommand = (script: string) => readOnlyRefusal(script) === undefined;

/** Whether one command only reads, as the hook check asks. */
export const readsOnly = (command: ShellCommand) => commandRefusal(command) === undefined;
