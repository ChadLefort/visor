import {
  type Assignment,
  type Command,
  type CommandArgument,
  type For,
  forEachChild,
  parse,
  type Redirect,
  type Statement,
  type SyntaxNode,
  type Word,
  type WordPart,
} from 'unbash';

/**
 * One command of a script: its words, with quotes and escapes resolved; whether an argument's value
 * is only known when it runs; the files its output redirects write; the commands its `$(…)`,
 * backticks and unquoted heredocs run; and the syntax in it the guard won't trust, which it refuses.
 * A command using a loop's variable comes once for each word the loop gives it.
 */
export type ShellCommand = {
  words: string[];
  runtime: boolean;
  /** An unquoted variable or substitution, which could split an argument into several. */
  splits: boolean;
  targets: string[];
  nested: ShellCommand[];
  unsupported: string[];
};

const emptyCommand = (): ShellCommand => ({
  words: [],
  runtime: false,
  splits: false,
  targets: [],
  nested: [],
  unsupported: [],
});

// Syntax that makes a word other than it reads. unbash decodes `$'…'`, but a command never needs
// to be spelled in escapes, so it's refused rather than trusted; `$"…"` is translated as it runs.
// What unbash can't read, like zsh's `${(e)…}`, isn't bash, so what it runs can't be known.
const UNSUPPORTED: Partial<Record<SyntaxNode['type'], string>> = {
  AnsiCQuoted: 'ANSI-C quoting',
  LocaleString: 'locale quoting',
  BraceExpansion: 'brace expansion',
  ProcessSubstitution: 'process substitution',
  Function: 'a function definition',
  Unknown: 'syntax bash doesn’t know',
};

// A duplication like `2>&1` or `>&-` writes no file; `>&file` does.
const DUPLICATE = /^(?:\d+-?|-)$/;

const outputTarget = ({ operator, target }: Redirect) => {
  if (!target || !operator.includes('>')) return undefined;

  return operator === '>&' && DUPLICATE.test(target.value) ? undefined : target.value;
};

const assignmentWord = ({ name, value }: Assignment) =>
  `${name}=${value.type === 'Word' ? value.value : value.elements.map((word) => word.value).join(' ')}`;

const prefixWords = ({ prefix }: Command) =>
  prefix.flatMap((item) => (item.type === 'Assignment' ? [assignmentWord(item)] : []));

// A command's words in order, its assignments as `NAME=value`, past its redirects.
const commandWords = (command: Command) => [
  ...prefixWords(command),
  ...(command.name ? [command.name.value] : []),
  ...command.args.map((arg) => (arg.type === 'Word' ? arg.value : assignmentWord(arg))),
];

// Quoted text and plain letters read as they're written; a variable, a substitution or an
// unquoted pattern is only known when it runs.
const settled = (word: Word) =>
  (word.parts ?? []).every(
    (part) =>
      part.type === 'Literal' ||
      part.type === 'SingleQuoted' ||
      (part.type === 'DoubleQuoted' && part.parts.every((child) => child.type === 'Literal')),
  );

const EXPANSIONS = new Set(['SimpleExpansion', 'ParameterExpansion', 'CommandExpansion']);

const splits = (word: Word) => (word.parts ?? []).some((part) => EXPANSIONS.has(part.type));

const argumentWords = (arg: CommandArgument): readonly Word[] => {
  if (arg.type === 'Word') return [arg];

  return arg.value.type === 'Word' ? [arg.value] : arg.value.elements;
};

/** The words each loop variable in scope can hold, or nothing when the script sets IFS. */
type Bindings = ReadonlyMap<string, readonly string[]> | undefined;

// Words that splitting and globbing leave alone, so `$t` is exactly one of them.
const PLAIN = /^[\w.,:@%+/=-]+$/;
const MAX_VARIANTS = 32;

// Commands that can set a variable other than by a plain assignment.
const SETTERS = new Set([
  'eval',
  'read',
  'mapfile',
  'readarray',
  'getopts',
  'declare',
  'typeset',
  'local',
  'export',
  'readonly',
  'let',
  'source',
  '.',
  'unset',
]);

// Whether anything in a loop's body could give its variable a value other than the loop's.
const setsVariable = (body: SyntaxNode, name: string) => {
  let sets = false;

  const walk = (node: SyntaxNode) => {
    sets ||=
      (node.type === 'Assignment' && node.name === name) ||
      ((node.type === 'For' || node.type === 'Select') && node.name.value === name) ||
      (node.type === 'ParameterExpansion' && Boolean(node.operation?.operator.includes('='))) ||
      (node.type === 'Command' &&
        (SETTERS.has(node.name?.value ?? '') ||
          (node.name?.value === 'printf' && node.args.some((arg) => arg.text.startsWith('-v')))));

    if (!sets) forEachChild(node, walk);
  };

  walk(body);

  return sets;
};

// The bindings left once a statement that could set some of them has run, or while it runs: a loop
// repeats, and a case can fall through, so a variable set anywhere in one isn't known in it.
const unbound = (bindings: Bindings, node: SyntaxNode) => {
  if (!bindings) return undefined;

  const next = new Map(bindings);

  for (const name of bindings.keys()) if (setsVariable(node, name)) next.delete(name);

  return next;
};

// A statement of plain `name=value` assignments, settled and plain, binds each name for the
// statements after it, as a loop's words do. A pipeline, a condition or a background job runs its
// assignments in a subshell or maybe not at all, so it only unbinds.
const assigned = ({ command, background }: Statement, bindings: Bindings): Bindings => {
  if (!bindings) return undefined;

  const next = unbound(bindings, command);

  if (background || command.type !== 'Command' || command.name || command.suffix.length)
    return next;

  for (const item of command.prefix) {
    if (item.type !== 'Assignment') continue;

    const { name, value, index, append } = item;
    const plain = value.type === 'Word' && settled(value) && PLAIN.test(value.value);

    if (plain && !index && !append) next?.set(name, [value.value]);
    else next?.delete(name);
  }

  return next;
};

const loopBindings = ({ name, wordlist, body }: For, bindings: Bindings): Bindings => {
  if (!bindings) return undefined;

  const values = wordlist?.every(settled) ? wordlist.map((word) => word.value) : [];
  const next = new Map(bindings);

  if (
    values.length &&
    values.every((value) => PLAIN.test(value)) &&
    !setsVariable(body, name.value)
  )
    next.set(name.value, values);
  else next.delete(name.value);

  return next;
};

// Every way to join one choice from each list, or nothing past a few dozen or with an unknown.
const joined = (lists: readonly (readonly string[] | undefined)[]) =>
  lists.reduce<readonly string[] | undefined>(
    (done, list) =>
      done && list && done.length * list.length <= MAX_VARIANTS
        ? done.flatMap((start) => list.map((end) => start + end))
        : undefined,
    [''],
  );

const partValues = (part: WordPart, bindings: Bindings): readonly string[] | undefined => {
  if (part.type === 'Literal' || part.type === 'SingleQuoted') return [part.value];

  if (part.type === 'DoubleQuoted')
    return joined(part.parts.map((child) => partValues(child, bindings)));

  if (part.type === 'SimpleExpansion') return bindings?.get(part.text.slice(1));

  if (part.type === 'ParameterExpansion' && !part.prefix && !part.index && !part.operation)
    return bindings?.get(part.parameter);

  return undefined;
};

const wordValues = (word: Word, bindings: Bindings) =>
  settled(word)
    ? [word.value]
    : joined((word.parts ?? []).map((part) => partValues(part, bindings)));

// A command's words for each value its loop variables can take, when they're all it depends on.
const variants = (node: Command, bindings: Bindings) => {
  const { name, args } = node;

  if (!bindings?.size || args.some((arg) => arg.type !== 'Word')) return undefined;

  const words = [...(name ? [name] : []), ...args.flatMap(argumentWords)];

  if (words.every(settled)) return undefined;

  return words
    .map((word) => wordValues(word, bindings))
    .reduce<string[][] | undefined>(
      (done, values) =>
        done && values && done.length * values.length <= MAX_VARIANTS
          ? done.flatMap((start) => values.map((value) => [...start, value]))
          : undefined,
      [prefixWords(node)],
    );
};

// Walks the tree, giving each command found to the command whose words or redirects hold it, or
// to the script. Loops, conditions, subshells, groups, pipelines and the rest are walked through.
const visit = (node: SyntaxNode, owner: ShellCommand, bindings: Bindings, assigns: boolean) => {
  const next = (child: SyntaxNode, scope = bindings) => visit(child, owner, scope, assigns);

  if (node.type === 'Command') {
    const commands = variants(node, bindings)?.map((words) => ({ ...emptyCommand(), words })) ?? [
      {
        ...emptyCommand(),
        words: commandWords(node),
        runtime: !node.args.flatMap(argumentWords).every(settled),
        splits: node.args.flatMap(argumentWords).some(splits),
      },
    ];

    const [command = emptyCommand()] = commands;

    owner.nested.push(...commands);
    forEachChild(node, (child) => visit(child, command, bindings, assigns));

    return;
  }

  if (node.type === 'For') {
    const inside = loopBindings(node, bindings);

    forEachChild(node, (child) => next(child, child === node.body ? inside : bindings));

    return;
  }

  // A nested script reports its own errors, and what can't be parsed can't be checked.
  if (node.type === 'Script' && node.errors?.length) owner.unsupported.push('a syntax error');

  // With `assigns`, each statement runs with what the ones before it bound.
  if (assigns && (node.type === 'Script' || node.type === 'CompoundList')) {
    let scope = bindings;

    for (const statement of node.commands) {
      next(statement, unbound(scope, statement));
      scope = assigned(statement, scope);
    }

    return;
  }

  const unsupported = UNSUPPORTED[node.type];

  if (unsupported) {
    owner.unsupported.push(unsupported);

    return;
  }

  if (node.type === 'Redirect') {
    const target = outputTarget(node);

    if (target !== undefined) owner.targets.push(target);
  }

  forEachChild(node, (child) => next(child));
};

/**
 * A script's commands as bash reads them, parsed by unbash. Without `loops`, a loop's variable is
 * as unknown as any other, as for a script handed on by one that sets IFS. With `assigns`, a plain
 * `name=value` statement binds its variable for the statements after it, as a loop does. Comments
 * and quoted heredoc bodies aren't commands; the syntax a compound statement holds itself, like a
 * redirect after a loop, comes as a command with no words.
 */
export const shellCommands = (script: string, loops = true, assigns = false) => {
  const root = emptyCommand();

  // IFS changes how a variable splits, so a script that sets it gets no loop values.
  visit(parse(script), root, loops && !/\bIFS\b/.test(script) ? new Map() : undefined, assigns);

  return root.targets.length || root.unsupported.length ? [...root.nested, root] : root.nested;
};

// Bash's arithmetic, which reads a variable's value as an expression, so a subscript in it, like
// `a[$(touch x)]`, runs: in `$((…))`, `((…))`, `[[ … -eq … ]]`, a subscript or an offset that
// isn't a plain number, and `-v`. An indirect `${!x}` and the `@P` transform expand a value the
// same way.
const PLAIN_SUBSCRIPT = /^\s*(?:-?\d+|@|\*)?\s*$/;

const TEST_ARITHMETIC = new Set(['-eq', '-ne', '-lt', '-le', '-gt', '-ge']);

const evaluates = (node: SyntaxNode) => {
  switch (node.type) {
    case 'ArithmeticExpansion':
    case 'ArithmeticCommand':
    case 'ArithmeticFor':
      return true;
    case 'TestBinary':
      return TEST_ARITHMETIC.has(node.operator);
    case 'TestUnary':
      return node.operator === '-v' || node.operator === '-R';
    case 'Assignment':
      return node.index !== undefined && !PLAIN_SUBSCRIPT.test(node.index.value);
    case 'ParameterExpansion':
      return (
        (node.index !== undefined && !PLAIN_SUBSCRIPT.test(node.index.value)) ||
        (node.prefix === '!' &&
          node.operation?.type !== 'Names' &&
          !/^\s*[@*]\s*$/.test(node.index?.value ?? '')) ||
        node.operation?.type === 'Transform'
      );
    case 'Slice':
      return ![node.offset, node.length].every(
        (word) => word === undefined || PLAIN_SUBSCRIPT.test(word.value),
      );
    default:
      return false;
  }
};

/** Whether bash would read a value in the script as code, which only a read-only check needs. */
export const evaluatesValues = (script: string) => {
  let found = false;

  const walk = (node: SyntaxNode) => {
    found ||= evaluates(node);

    if (!found) forEachChild(node, walk);
  };

  walk(parse(script));

  return found;
};
