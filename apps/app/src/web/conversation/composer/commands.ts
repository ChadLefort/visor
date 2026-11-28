import type { SkillInfo } from '@visor/shared/capabilities';
import type { AgentStatus } from '@visor/shared/conversation';
import { BRANCH_NAME } from '@visor/shared/github';
import { findModel } from '@visor/shared/models/model-search';
import { readThinkingCommand, SLASH_COMMANDS } from '@visor/shared/slash-commands';
import {
  hasRepository,
  isChat,
  type ModelOption,
  stageNameOf,
  type ThinkingLevel,
  type Ticket,
} from '@visor/shared/types';
import { runCommand } from '@visor/ui/commands/registry';
import { toast } from '@visor/ui/toast';

import { choose, preferences } from '@/web/preferences/store';
import { SHOW_KEYS } from '@/web/vim/command-ids';

import type { SlashCommand } from './slash-commands';

type CommandActions = {
  approve: () => void;
  setMode: (mode: Ticket['mode']) => void;
  stop: () => void;
  compact: (instructions: string) => void;
  addTodo: (subject: string) => void;
  /** Asks a side question in a side chat about this conversation, which carries on undisturbed. */
  btw: (question: string) => void;
  send: (message: string) => void;
  setThinking: (level: ThinkingLevel) => void;
  /** Whether Visor's chats show thinking, which `/thinking` on its own flips. */
  thinkingShown: { on: boolean; set: (on: boolean) => void };
  newChat?: () => void;
  /** Left out on narrow screens, where Vim is off. */
  toggleVim?: () => void;
  /** Left out until this machine can speak. */
  voice?: { on: boolean; toggle: () => void };
  /** Sends `/skill:name request`, which the backend expands into the skill's text. */
  runSkill: (name: string, request: string) => void;
  models: ModelOption[];
  setModel: (model: ModelOption) => void;
  /** Left out for a model without a fast mode. */
  toggleFast?: () => void;
  copyReply: () => void;
  /** Each left out where there's nothing to open, like a chat with no folder or pull request. */
  openCode?: () => void;
  openPullRequest?: () => void;
  openJira?: () => void;
  resume: () => void;
};

// Stage commands only apply to tickets; chats get workspace commands instead.
const workflowCommands = (ticket: Ticket, actions: CommandActions): SlashCommand[] => {
  if (isChat(ticket))
    return ticket.repository && !ticket.workspace
      ? [
          {
            name: 'worktree',
            argument: '<branch>',
            description: 'Move this chat into its own worktree',
            run: (branch) => {
              if (BRANCH_NAME.test(branch))
                actions.send(
                  `Move into a worktree now: call prepare_workspace with branch "${branch}" and no services, then keep working there.`,
                );
            },
          },
        ]
      : [];

  const auto = ticket.mode === 'auto';

  return [
    ...(ticket.status === 'approval'
      ? [
          {
            name: 'approve',
            description: `Approve the ${stageNameOf(ticket, ticket.stage)} stage`,
            run: actions.approve,
          },
        ]
      : []),
    {
      name: auto ? 'manual' : 'auto',
      ...SLASH_COMMANDS[auto ? 'manual' : 'auto'],
      run: () => actions.setMode(auto ? 'manual' : 'auto'),
    },
  ];
};

const skillCommands = (skills: SkillInfo[], runSkill: CommandActions['runSkill']): SlashCommand[] =>
  skills.map((skill) => ({
    name: `skill:${skill.name}`,
    argument: '[request]',
    description: skill.description,
    searchOnly: true,
    run: (request) => runSkill(skill.name, request),
  }));

const thinkingCommand = (
  levels: readonly ThinkingLevel[],
  current: ThinkingLevel | undefined,
  { setThinking, thinkingShown }: Pick<CommandActions, 'setThinking' | 'thinkingShown'>,
): SlashCommand => ({
  name: 'thinking',
  ...SLASH_COMMANDS.thinking,
  ...(current ? { description: `${SLASH_COMMANDS.thinking.description} (now ${current})` } : {}),
  run: (argument) => {
    const command = readThinkingCommand(argument, levels);

    if (command.kind === 'toggle') thinkingShown.set(!thinkingShown.on);
    else if (command.kind === 'show') thinkingShown.set(command.on);
    else if (command.kind === 'level') setThinking(command.level);
    else toast.info(command.message);
  },
});

const modelCommands = (agent: AgentStatus, actions: CommandActions): SlashCommand[] => [
  {
    name: 'model',
    argument: '<model>',
    description: `Switch the model (now ${agent.model.name})`,
    isDisabled: actions.models.length < 2,
    run: (typed) => {
      const model = findModel(actions.models, typed);

      if (model) actions.setModel(model);
    },
  },
  ...(actions.toggleFast
    ? [
        {
          name: 'fast',
          description: `Turn fast mode ${agent.fast ? 'off' : 'on'}`,
          run: actions.toggleFast,
        },
      ]
    : []),
];

const openCommands = (ticket: Ticket, actions: CommandActions): SlashCommand[] => {
  const optional = (name: string, description: string, run?: () => void) =>
    run ? [{ name, description, run }] : [];

  const coding = hasRepository(ticket);

  return [
    { name: 'copy', ...SLASH_COMMANDS.copy, run: actions.copyReply },
    {
      name: 'context',
      description: "Show what's in the context window",
      run: () => runCommand('context'),
    },
    ...optional('code', 'Open the code view in this folder', actions.openCode),
    ...(coding
      ? [
          { name: 'diff', description: 'Show the diff', run: () => runCommand('diff') },
          {
            name: 'fork',
            description: 'Fork this conversation to Visor',
            run: () => runCommand('fork'),
          },
        ]
      : []),
    ...optional('pr', 'Open the pull request', actions.openPullRequest),
    ...optional('jira', 'Open the Jira ticket', actions.openJira),
    { name: 'resume', description: 'Find another conversation', run: actions.resume },
    { name: 'keys', description: 'Show all keyboard shortcuts', run: () => runCommand(SHOW_KEYS) },
  ];
};

const SECTIONS = ['todos', 'agents', 'review'] as const;

// A section closed with its X comes back here; with none named, every closed one does, or, when
// none is closed, they all go.
const progressCommand = (): SlashCommand => ({
  name: 'progress',
  argument: SECTIONS.join('|'),
  description: 'Show or hide the todos, agents and review sections',
  run: (name) => {
    const { closed } = preferences.getState();
    const section = SECTIONS.find((item) => item === name.trim().toLowerCase());

    if (section) {
      choose('closed', section, !closed[section]);

      return;
    }

    const anyClosed = SECTIONS.some((item) => closed[item]);

    for (const item of SECTIONS) choose('closed', item, !anyClosed);
  },
});

const vimCommand = (toggleVim: () => void): SlashCommand => ({
  name: 'vim',
  description: 'Toggle Vim keys in this box',
  run: toggleVim,
});

const voiceCommand = ({ on, toggle }: NonNullable<CommandActions['voice']>): SlashCommand => ({
  name: 'voice',
  description: `${on ? 'Hide' : 'Show'} Listen on Visor's replies in this conversation`,
  run: toggle,
});

export const composerCommands = (
  ticket: Ticket,
  agent: AgentStatus,
  actions: CommandActions,
  skills: SkillInfo[] = [],
): SlashCommand[] => [
  ...(actions.newChat ? [{ name: 'new', ...SLASH_COMMANDS.new, run: actions.newChat }] : []),
  ...workflowCommands(ticket, actions),
  {
    name: 'todo',
    ...SLASH_COMMANDS.todo,
    run: (subject) => {
      if (subject) actions.addTodo(subject);
    },
  },
  {
    name: 'btw',
    ...SLASH_COMMANDS.btw,
    run: (question) => {
      if (question) actions.btw(question);
    },
  },
  {
    name: 'compact',
    ...SLASH_COMMANDS.compact,
    run: actions.compact,
  },
  thinkingCommand(agent.model.thinkingLevels, agent.thinkingLevel, actions),
  ...modelCommands(agent, actions),
  ...(ticket.status === 'running'
    ? [{ name: 'stop', ...SLASH_COMMANDS.stop, run: actions.stop }]
    : []),
  ...openCommands(ticket, actions),
  progressCommand(),
  ...(actions.toggleVim ? [vimCommand(actions.toggleVim)] : []),
  ...(actions.voice ? [voiceCommand(actions.voice)] : []),
  ...skillCommands(skills, actions.runSkill),
];

type NewChatActions = Pick<
  CommandActions,
  'setThinking' | 'thinkingShown' | 'toggleVim' | 'runSkill'
> & {
  setMode?: (mode: 'folder' | 'worktree') => void;
};

export const newChatCommands = (
  model: { thinkingLevels: ThinkingLevel[] } | undefined,
  thinking: ThinkingLevel | undefined,
  actions: NewChatActions,
  skills: SkillInfo[] = [],
): SlashCommand[] => [
  ...(actions.setMode
    ? [
        {
          name: 'worktree',
          description: 'Start this chat in its own worktree',
          run: () => actions.setMode?.('worktree'),
        },
        {
          name: 'folder',
          description: 'Start this chat in the project folder',
          run: () => actions.setMode?.('folder'),
        },
      ]
    : []),
  thinkingCommand(model?.thinkingLevels ?? [], thinking, actions),
  ...(actions.toggleVim ? [vimCommand(actions.toggleVim)] : []),
  ...skillCommands(skills, actions.runSkill),
];
