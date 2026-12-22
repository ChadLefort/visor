import type { AgentStatus } from '@visor/shared/chats/conversation';
import { hasRepository, isChat, stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import {
  fillSlashTemplate,
  readThinkingCommand,
  SLASH_COMMANDS,
} from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import { BRANCH_NAME } from '@visor/shared/github/github';
import type { ModelOption, ThinkingLevel } from '@visor/shared/models/model-options';
import { findModel } from '@visor/shared/models/model-search';
import { SKILL_COMMAND } from '@visor/shared/skills/skill-block';
import type { SkillInfo } from '@visor/shared/tools/capabilities';
import { runCommand } from '@visor/ui/commands/registry';
import { toast } from '@visor/ui/toasts/toast';

import { choose, preferences } from '~/web/preferences/store';
import { SHOW_KEYS } from '~/web/vim/command-ids';

type CommandActions = {
  approve: () => void;
  setMode: (mode: Ticket['mode']) => void;
  stop: () => void;
  compact: (instructions: string) => void;
  addTodo: (subject: string) => void;
  btw: (question: string) => void;
  send: (message: string) => void;
  setThinking: (level: ThinkingLevel) => void;
  thinkingShown: { on: boolean; set: (on: boolean) => void };
  newChat?: () => void;
  toggleVim?: () => void;
  voice?: { conversation: boolean; toggle: () => void };
  runSkill: (name: string, request: string) => void;
  models: ModelOption[];
  setModel: (model: ModelOption) => void;
  toggleFast?: () => void;
  copyReply: () => void;
  openCode?: () => void;
  openPullRequest?: () => void;
  openJira?: () => void;
  resume: () => void;
};

const workflowCommands = (ticket: Ticket, actions: CommandActions): SlashCommand[] => {
  if (isChat(ticket)) {
    return ticket.repository && !ticket.workspace
      ? [
          {
            name: 'worktree',
            argument: SLASH_COMMANDS.worktree.argument,
            description: SLASH_COMMANDS.worktree.description,
            run: (branch) => {
              if (BRANCH_NAME.test(branch)) {
                actions.send(fillSlashTemplate(SLASH_COMMANDS.worktree.prompt, { branch }));
              }
            },
          },
        ]
      : [];
  }

  const auto = ticket.mode === 'auto';

  return [
    ...(ticket.status === 'approval'
      ? [
          {
            name: 'approve',
            description: fillSlashTemplate(SLASH_COMMANDS.approve.description, {
              stage: stageNameOf(ticket, ticket.stage),
            }),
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
    name: `${SKILL_COMMAND}${skill.name}`,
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
    ...SLASH_COMMANDS.model,
    description: `${SLASH_COMMANDS.model.description} (now ${agent.model.name})`,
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
          description: fillSlashTemplate(SLASH_COMMANDS.fast.description, {
            state: agent.fast ? 'off' : 'on',
          }),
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
    { name: 'context', ...SLASH_COMMANDS.context, run: () => runCommand('context') },
    ...optional('code', 'Open the code view in this directory', actions.openCode),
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
    ...optional('pr', SLASH_COMMANDS.pr.description, actions.openPullRequest),
    ...optional('jira', SLASH_COMMANDS.jira.description, actions.openJira),
    { name: 'resume', ...SLASH_COMMANDS.resume, run: actions.resume },
    { name: 'keys', description: 'Show all keyboard shortcuts', run: () => runCommand(SHOW_KEYS) },
  ];
};

const SECTIONS = ['todos', 'agents', 'review'] as const;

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

const voiceCommand = ({
  conversation,
  toggle,
}: NonNullable<CommandActions['voice']>): SlashCommand => ({
  name: 'voice',
  description: `${conversation ? 'End' : 'Start'} voice mode: talk with Visor and hear its replies`,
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
          description: 'Start this chat in the project directory',
          run: () => actions.setMode?.('folder'),
        },
      ]
    : []),
  thinkingCommand(model?.thinkingLevels ?? [], thinking, actions),
  ...(actions.toggleVim ? [vimCommand(actions.toggleVim)] : []),
  ...skillCommands(skills, actions.runSkill),
];
