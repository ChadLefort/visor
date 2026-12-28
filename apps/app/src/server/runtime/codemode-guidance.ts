import type { Message } from '@earendil-works/pi-ai';
import { getCurrentTools } from '@earendil-works/pi-ai/utils/transcript';
import { defineExtension, GenerationTask, hook, section } from '@earendil-works/pi-durable';
import type { Extension, PromptInput } from '@earendil-works/pi-durable';
import { TOOL_NAMES, toolInfo } from '@visor/shared/tools/tool-catalog';

const formatNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

export const offersCodemode = (input: PromptInput) =>
  input.agent.tools.some((tool) => tool.name === TOOL_NAMES.codemode);

export const howToReach = (input: PromptInput) =>
  offersCodemode(input) ? 'from a codemode script' : 'loaded with tool_search';

export const LOADED = 'which is loaded already, so call it directly';

const directOnlyClause = (input: PromptInput) => {
  const callable = new Set(input.agent.callable.map((tool) => tool.name));

  const directOnly = [
    ...new Set(input.agent.tools.map((tool) => tool.name).filter((name) => !callable.has(name))),
  ];

  if (directOnly.length === 0) return '';

  const verb = directOnly.length === 1 ? 'is a direct call only' : 'are direct calls only';

  return `, except ${formatNames(directOnly)}, which ${verb}`;
};

const LISTED_FIRST = [TOOL_NAMES.todos, TOOL_NAMES.cron];

const ownerToolsLines = ({ agent }: PromptInput) => {
  const loaded = new Set(agent.tools.map(({ name }) => name));

  const names = agent.callable
    .filter(
      ({ name, deferred }) =>
        deferred === true &&
        !loaded.has(name) &&
        toolInfo(name)?.scope === 'personal' &&
        !toolInfo(name)?.attachment,
    )
    .map(({ name }) => name);

  if (!names.length) return [];

  return [
    `Scripts can call ${formatNames(names)} without a tool_search first. One script shows their arguments and does a first lookup with \`action\` alone, since other fields are a guess until you've read them, and only the next one changes something:`,
    ...LISTED_FIRST.filter((name) => names.includes(name))
      .slice(0, 1)
      .map((name) => `text(await api('${name}')); return tools.${name}({ action: 'list' });`),
  ];
};

const guidanceFor = (input: PromptInput) =>
  [
    'Every reply you send reads this whole conversation again, so what a task costs is mostly how many replies it takes. Work in codemode scripts: before a call, think what you would run next, and when you can already name it, put both in one script.',
    'One script looks around (search, then read what matched), makes edits and runs the check that follows, goes through files, pull requests or tickets, drives a browser page from start to finish, filters long output, and waits or polls (bash with sleep, since scripts have no timers). Call a tool directly for one command whose output decides everything after it, or send a few unrelated calls together in one reply.',
    'Never do sums in your head, even short ones: run `return (12.5 + 48) * 3;`.',
    `Scripts call your tools as \`tools.<name>(args)\` with the same arguments${directOnlyClause(input)}. The codemode section names the tools only scripts can call. bash resolves to { output, truncated, exitCode } even when the command fails; other tools reject, so catch where one miss shouldn't end the script. Return only what you need to read:`,
    'const { output } = await tools.bash({ command: "rg -l \'createSession\' src | head -8" });',
    String.raw`const files = output.trim().split('\n').filter(Boolean);`,
    'const found = await Promise.all(files.map(async (path) => {',
    '  const { output } = await tools.bash({ command: `rg -n -C 6 createSession ${path}` });',
    '  return `## ${path}\\n${output}`;',
    '}));',
    String.raw`return found.join('\n');`,
    ...ownerToolsLines(input),
  ].join('\n');

const BASH_NUDGE =
  'When you already know the next command too, use codemode, which can call bash, read and edit, for both in one script.';

const nudgeBash = (message: Message): Message =>
  message.role === 'system' && message.toolsAdded?.some((tool) => tool.name === TOOL_NAMES.bash)
    ? {
        ...message,
        toolsAdded: message.toolsAdded.map((tool) =>
          tool.name === TOOL_NAMES.bash
            ? { ...tool, description: `${tool.description}\n\n${BASH_NUDGE}` }
            : tool,
        ),
      }
    : message;

// oxlint-disable-next-line visor/comments
// A tool's description is the same in every conversation, so bash learns about codemode per request.
export const codemodeGuidanceExtension = defineExtension({
  name: 'durable.codemode-guidance',
  sections: [
    section('codemode_use', (input) => (offersCodemode(input) ? guidanceFor(input) : undefined)),
  ],
  hooks: [
    hook(GenerationTask, {
      beforeRequest: ({ messages }) =>
        getCurrentTools(messages).some((tool) => tool.name === TOOL_NAMES.codemode)
          ? { messages: messages.map(nudgeBash) }
          : undefined,
    }),
  ],
});

// oxlint-disable-next-line visor/comments -- Pi Durable's own section ignores what the conversation is offered
// Pi Durable adds its section whether or not the conversation is offered codemode.
export const codemodeListing = (extension: Extension): Extension => ({
  ...extension,
  sections: extension.sections?.map((item) => ({
    ...item,
    render: (input, context) => (offersCodemode(input) ? item.render(input, context) : undefined),
  })),
});
