import type { ThinkingLevel } from '../models/model-options';
import { SKILL_COMMAND } from '../skills/skill-block';
import type { SkillInfo } from '../tools/capabilities';

export const SLASH_COMMANDS = {
  new: { description: 'Start a new chat' },
  auto: { description: 'Continue through stages' },
  manual: { description: 'Pause after each stage' },
  todo: { argument: '<text>', description: 'Add an item to the checklist above the conversation' },
  btw: {
    argument: '<question>',
    description: 'Ask a side question in a side chat, without interrupting',
  },
  compact: {
    argument: '[focus]',
    description: 'Summarize the conversation so far to free up context',
  },
  stop: { description: 'Stop the current response' },
  copy: { description: "Copy Visor's last reply" },
  worktree: {
    argument: '<branch>',
    description: 'Move this chat into its own worktree',
    prompt:
      'Move into a worktree now: call prepare_workspace with branch "{branch}" and no services, then keep working there.',
  },
  approve: { description: 'Approve the {stage} stage' },
  fast: { description: 'Turn fast mode {state}' },
  fork: { description: 'Fork this conversation to Pi' },
  model: { argument: '<model>', description: 'Switch the model' },
  context: { description: "Show what's in the context window" },
  pr: { description: 'Open the pull request' },
  jira: { description: 'Open the Jira ticket' },
  resume: { description: 'Find another conversation' },
  thinking: {
    argument: '[on|off|level]',
    description: 'Show or hide thinking, or set the thinking level',
  },
  vim: { description: 'Toggle Vim keys in this box' },
  voice: { description: "Listen on Visor's replies in this conversation" },
} as const satisfies Record<string, { argument?: string; description: string; prompt?: string }>;

export const CODE_COMMAND = { name: 'code', description: 'Open the code view in this directory' };
export const KEYS_COMMAND = { name: 'keys', description: 'Show all keyboard shortcuts' } as const;
export const VIM_COMMAND = { name: 'vim', description: 'Toggle Vim keys in this box' } as const;

export const fillSlashTemplate = (template: string, values: Record<string, string>) =>
  template.replaceAll(/\{(\w+)\}/g, (placeholder, name: string) => values[name] ?? placeholder);

export type SlashCommand = {
  name: string;
  description: string;
  typed?: string;
  argument?: string;
  isDisabled?: boolean;
  searchOnly?: boolean;
  run: (argument: string) => void;
};

export const skillCommands = (
  skills: readonly Pick<SkillInfo, 'name' | 'description'>[],
  runSkill: (name: string, request: string) => void,
): SlashCommand[] =>
  skills.map(({ name, description }) => ({
    name: `${SKILL_COMMAND}${name}`,
    argument: '[request]',
    description,
    searchOnly: true,
    run: (request) => runSkill(name, request),
  }));

export const typedCommand = (command: SlashCommand) => command.typed ?? `/${command.name}`;

export const parseCommand = (commands: readonly SlashCommand[], content: string) => {
  const match = /^(\/\S+)(?:\s+([\s\S]*))?$/.exec(content.trim());
  const command = match && commands.find((candidate) => typedCommand(candidate) === match[1]);

  return command ? { command, argument: match[2]?.trim() ?? '' } : undefined;
};

export const matchingCommands = <Command extends { name: string; searchOnly?: boolean }>(
  commands: readonly Command[],
  content: string,
): Command[] => {
  const typed = /^\/(\S*)$/.exec(content)?.[1];

  if (typed === undefined) return [];

  const query = typed.toLowerCase();

  return commands
    .filter((command) => command.name.includes(query) && (query || !command.searchOnly))
    .sort(
      (first, second) =>
        Number(second.name.startsWith(query)) - Number(first.name.startsWith(query)),
    );
};

/**
 * What `/thinking` asks for in a Visor chat: on its own it flips whether chats show thinking, `on`
 * and `off` set that, and a level the model offers sets this chat's thinking level. Its `off`
 * level stays in the model picker, since `off` hides thinking here.
 */
export type ThinkingCommand =
  | { kind: 'toggle' }
  | { kind: 'show'; on: boolean }
  | { kind: 'level'; level: ThinkingLevel }
  | { kind: 'unknown'; message: string };

export const readThinkingCommand = (
  argument: string,
  levels: readonly ThinkingLevel[],
): ThinkingCommand => {
  const typed = argument.trim().toLowerCase();

  if (!typed) return { kind: 'toggle' };

  if (typed === 'on' || typed === 'off') return { kind: 'show', on: typed === 'on' };

  const level = levels.find((item) => item === typed);

  if (level) return { kind: 'level', level };

  const valid = ['on', 'off', ...levels.filter((item) => item !== 'off')];

  return { kind: 'unknown', message: `Use /thinking ${valid.join(', ')}.` };
};
