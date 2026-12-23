import type { AgentStatus } from '@visor/shared/chats/conversation';
import { canForkToPi } from '@visor/shared/chats/pi-handoff';
import type { Ticket } from '@visor/shared/chats/ticket';
import {
  conversationCommands,
  startPlaceCommands,
} from '@visor/shared/composer/conversation-commands';
import { progressCommand } from '@visor/shared/composer/progress-command';
import { KEYS_COMMAND, skillCommands, VIM_COMMAND } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import { thinkingCommand } from '@visor/shared/composer/thinking-command';
import type { ModelOption, ThinkingLevel } from '@visor/shared/models/model-options';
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

const thinkingRuns = ({
  setThinking,
  thinkingShown,
}: Pick<CommandActions, 'setThinking' | 'thinkingShown'>) => ({
  show: (on = !thinkingShown.on) => thinkingShown.set(on),
  setLevel: setThinking,
  say: toast.info,
});

const progress = () =>
  progressCommand(['todos', 'agents', 'review'], {
    isClosed: (section) => preferences.getState().closed[section] ?? false,
    close: (section, closed) => choose('closed', section, closed),
  });

const vimCommand = (toggleVim: () => void): SlashCommand => ({
  ...VIM_COMMAND,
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
  ...conversationCommands(
    { ticket, agent, models: actions.models },
    {
      new: actions.newChat,
      approve: actions.approve,
      setMode: actions.setMode,
      moveToWorktree: actions.send,
      todo: actions.addTodo,
      btw: actions.btw,
      compact: actions.compact,
      thinking: thinkingRuns(actions),
      setModel: (model) => {
        if (model) actions.setModel(model);
      },
      toggleFast: actions.toggleFast,
      stop: ticket.status === 'running' ? actions.stop : undefined,
      copy: actions.copyReply,
      context: () => runCommand('context'),
      code: actions.openCode,
      diff: () => runCommand('diff'),
      fork: () => runCommand('fork'),
      pr: actions.openPullRequest,
      jira: actions.openJira,
      resume: actions.resume,
    },
  ).filter(({ name }) => name !== 'fork' || canForkToPi(ticket)),
  { ...KEYS_COMMAND, run: () => runCommand(SHOW_KEYS) },
  progress(),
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
  level: ThinkingLevel | undefined,
  { setMode, ...actions }: NewChatActions,
  skills: SkillInfo[] = [],
): SlashCommand[] => [
  ...(setMode
    ? startPlaceCommands(
        () => setMode('worktree'),
        () => setMode('folder'),
      )
    : []),
  thinkingCommand({
    levels: model?.thinkingLevels ?? [],
    current: level,
    ...thinkingRuns(actions),
  }),
  ...(actions.toggleVim ? [vimCommand(actions.toggleVim)] : []),
  ...skillCommands(skills, actions.runSkill),
];
