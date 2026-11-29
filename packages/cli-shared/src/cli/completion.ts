import { singleQuote } from '@visor/shared/shell-quote';
import type { ArgDef, ArgsDef, CommandDef, SubCommandsDef } from 'citty';

// Builds the zsh completion script from the command tree, so it can't drift from the commands.
// A positional whose valueHint lists choices (`dev|build|test`) completes those choices.

type Resolvable<T> = T | Promise<T> | (() => T) | (() => Promise<T>);

const resolve = async <T>(value: Resolvable<T>): Promise<T> =>
  typeof value === 'function' ? (value as () => T | Promise<T>)() : value;

// Characters `_arguments` and `_describe` treat as syntax inside descriptions.
const describe = (value = '') => value.replaceAll(/[[\]:]/g, (character) => `\\${character}`);

const choicesOf = (arg: ArgDef) => {
  if (arg.type === 'enum') return arg.options ?? [];

  return (arg.type === 'positional' || arg.type === 'string') && arg.valueHint?.includes('|')
    ? arg.valueHint.split('|')
    : [];
};

const argSpecs = (args: ArgsDef) => {
  const positionals = Object.keys(args).filter((name) => args[name]?.type === 'positional');

  return Object.entries(args).map(([name, arg]) => {
    const choices = choicesOf(arg);
    const action = choices.length ? `(${choices.join(' ')})` : ' ';

    if (arg.type === 'positional') {
      return singleQuote(`${positionals.indexOf(name) + 1}:${name}:${action}`);
    }

    if (arg.type === 'boolean') return singleQuote(`--${name}[${describe(arg.description)}]`);

    return singleQuote(`--${name}=[${describe(arg.description)}]:${name}:${action}`);
  });
};

const functionName = (path: string[]) => `_${path.join('_').replaceAll(/[^\w]/g, '_')}`;

const describeSubcommands = (children: { child: string; command: CommandDef }[]) =>
  Promise.all(
    children.map(async ({ child, command }) => {
      const meta = command.meta ? await resolve(command.meta) : undefined;

      return meta?.hidden
        ? ''
        : `    ${singleQuote(`${child.replaceAll(':', String.raw`\:`)}:${describe(meta?.description)}`)}`;
    }),
  );

const renderCommand = async (path: string[], command: CommandDef): Promise<string[]> => {
  const subCommands = command.subCommands
    ? await resolve(command.subCommands as Resolvable<SubCommandsDef>)
    : undefined;

  const name = functionName(path);

  if (!subCommands) {
    const specs = argSpecs(command.args ? await resolve(command.args as Resolvable<ArgsDef>) : {});

    return [
      `${name}() {`,
      specs.length ? `  _arguments ${specs.join(' ')}` : "  _message 'no arguments'",
      '}',
    ];
  }

  const children = await Promise.all(
    Object.entries(subCommands).map(async ([child, value]) => ({
      child,
      command: await resolve(value),
    })),
  );

  const visible = await describeSubcommands(children);

  return [
    `${name}() {`,
    '  local curcontext="$curcontext" state line',
    "  _arguments -C '1: :->command' '*:: :->args'",
    '  case $state in',
    '    command)',
    '      local -a commands=(',
    ...visible.filter(Boolean),
    '      )',
    "      _describe 'command' commands",
    '      ;;',
    '    args)',
    '      case $line[1] in',
    ...children.map(
      ({ child }) => `        ${singleQuote(child)}) ${functionName([...path, child])} ;;`,
    ),
    '      esac',
    '      ;;',
    '  esac',
    '}',
    ...(
      await Promise.all(
        children.map(({ child, command: childCommand }) =>
          renderCommand([...path, child], childCommand),
        ),
      )
    ).flatMap((lines) => ['', ...lines]),
  ];
};

export const completionScript = async (name: string, subCommands: SubCommandsDef) => {
  const lines = await renderCommand([name], { subCommands });

  return [`#compdef ${name}`, '', ...lines, '', `${functionName([name])} "$@"`, ''].join('\n');
};
