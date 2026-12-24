import type { ConversationSnapshot } from '../chats/conversation';
import { hasRepository, isChat, stageNameOf } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { BRANCH_NAME } from '../github/github';
import type { ModelOption } from '../models/model-options';
import { findModel } from '../models/model-search';
import { CODE_COMMAND, fillSlashTemplate, SLASH_COMMANDS } from './slash-commands';
import type { SlashCommand } from './slash-commands';
import { thinkingCommand } from './thinking-command';
import type { ThinkingRuns } from './thinking-command';

type Run = () => void;

type ConversationRuns = {
  new?: Run;
  approve: Run;
  setMode: (mode: 'auto' | 'manual') => void;
  moveToWorktree: (message: string) => void;
  todo: (subject: string) => void;
  btw: (question: string) => void;
  compact: (focus: string) => void;
  thinking: ThinkingRuns;
  setModel: (model: ModelOption | undefined) => void;
  toggleFast?: Run;
  stop?: Run;
  copy?: Run;
  context: Run;
  code?: Run;
  diff: Run;
  fork: Run;
  pr?: Run;
  jira?: Run;
  resume: Run;
};

type Conversation = Pick<ConversationSnapshot, 'ticket' | 'agent'> & {
  models?: readonly ModelOption[];
};

const command = (name: string, description: string, run?: Run): SlashCommand[] =>
  run ? [{ name, description, run }] : [];

const withText = (run: (text: string) => void) => (text: string) => {
  if (text) run(text);
};

const approval = (ticket: Ticket, run: Run): SlashCommand => ({
  name: 'approve',
  description: fillSlashTemplate(SLASH_COMMANDS.approve.description, {
    stage: stageNameOf(ticket, ticket.stage),
  }),
  run,
});

const workflowCommands = (
  { ticket }: Conversation,
  { approve, setMode, moveToWorktree }: ConversationRuns,
): SlashCommand[] => {
  if (isChat(ticket)) {
    if (!ticket.repository || ticket.workspace) return [];

    const { argument, description, prompt } = SLASH_COMMANDS.worktree;

    return [
      {
        name: 'worktree',
        argument,
        description,
        run: (branch) => {
          if (BRANCH_NAME.test(branch)) moveToWorktree(fillSlashTemplate(prompt, { branch }));
        },
      },
    ];
  }

  const next = ticket.mode === 'auto' ? 'manual' : 'auto';

  return [
    ...(ticket.status === 'approval' ? [approval(ticket, approve)] : []),
    { name: next, ...SLASH_COMMANDS[next], run: () => setMode(next) },
  ];
};

const modelCommands = (
  { agent, models }: Conversation,
  { thinking, setModel, toggleFast }: ConversationRuns,
): SlashCommand[] => {
  const { model, thinkingLevel, fast } = agent;

  const speed = fillSlashTemplate(SLASH_COMMANDS.fast.description, { state: fast ? 'off' : 'on' });

  return [
    thinkingCommand({ levels: model.thinkingLevels, current: thinkingLevel, ...thinking }),
    {
      name: 'model',
      ...SLASH_COMMANDS.model,
      description: `${SLASH_COMMANDS.model.description} (now ${model.name})`,
      isDisabled: models !== undefined && models.length < 2,
      run: (typed) => setModel(findModel(models ?? [], typed)),
    },
    ...command('fast', speed, toggleFast),
  ];
};

const openCommands = ({ ticket }: Conversation, runs: ConversationRuns): SlashCommand[] => [
  ...command('copy', SLASH_COMMANDS.copy.description, runs.copy),
  ...command('context', SLASH_COMMANDS.context.description, runs.context),
  ...command(CODE_COMMAND.name, CODE_COMMAND.description, runs.code),
  ...(hasRepository(ticket)
    ? [
        ...command('diff', 'Show the diff', runs.diff),
        ...command('fork', SLASH_COMMANDS.fork.description, runs.fork),
      ]
    : []),
  ...command('pr', SLASH_COMMANDS.pr.description, runs.pr),
  ...command('jira', SLASH_COMMANDS.jira.description, runs.jira),
  ...command('resume', SLASH_COMMANDS.resume.description, runs.resume),
];

export const conversationCommands = (
  conversation: Conversation,
  runs: ConversationRuns,
): SlashCommand[] => [
  ...command('new', SLASH_COMMANDS.new.description, runs.new),
  ...workflowCommands(conversation, runs),
  { name: 'todo', ...SLASH_COMMANDS.todo, run: withText(runs.todo) },
  { name: 'btw', ...SLASH_COMMANDS.btw, run: withText(runs.btw) },
  { name: 'compact', ...SLASH_COMMANDS.compact, run: runs.compact },
  ...modelCommands(conversation, runs),
  ...command('stop', SLASH_COMMANDS.stop.description, runs.stop),
  ...openCommands(conversation, runs),
];

export const startPlaceCommands = (toWorktree?: Run, toFolder?: Run): SlashCommand[] => [
  ...command('worktree', 'Start this chat in its own worktree', toWorktree),
  ...command('folder', 'Start this chat in the project directory', toFolder),
];
