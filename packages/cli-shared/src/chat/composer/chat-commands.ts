import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { hasRepository, isChat, stageNameOf } from '@visor/shared/chats/ticket';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { progressCommand } from '@visor/shared/composer/progress-command';
import {
  CODE_COMMAND,
  fillSlashTemplate,
  skillCommands,
  SLASH_COMMANDS,
} from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import { thinkingCommand } from '@visor/shared/composer/thinking-command';
import { BRANCH_NAME } from '@visor/shared/github/github';
import type { AgentSettings, ModelOption } from '@visor/shared/models/model-options';
import { findModel } from '@visor/shared/models/model-search';
import { settingsForModel } from '@visor/shared/models/model-settings';
import { codePage } from '@visor/shared/navigation/web-shell';
import { skillCommand } from '@visor/shared/skills/skill-block';

import { agentsWorking } from '../agents/agent-look';
import type { ConversationActions } from '../backend/actions';
import { checklistOpens } from '../dock/todo-marks';
import { jiraPage, pullPage } from '../links/pages';
import type { ExternalLinks } from '../links/useWorkState';
import type { Outgoing } from '../screen/outgoing';
import type { ChatStore } from '../screen/store';
import { enterSideChat } from '../side-chat/enter-side-chat';
import type { Skill } from '../suggestions/useSkills';

const SIDE_CHAT_READY = 'Your side chat started. Press Ctrl-P to find it in your chats.';

type ChatCommandOptions = {
  snapshot: ConversationSnapshot;
  actions: ConversationActions;
  store: ChatStore;
  run: (action: () => Promise<unknown>) => void;
  say: (message: string) => void;
  copy: (text: string) => void;
  quit: () => void;
  take: Outgoing['take'];
  box: readonly SlashCommand[];
  browse: (target: string) => void;
  showThinking: (on?: boolean) => Promise<void>;
  links?: ExternalLinks;
  tall: boolean;
  skills: readonly Skill[];
  models: readonly ModelOption[];
};

const settingsOf = ({ model, thinkingLevel, fast }: ConversationSnapshot['agent']) =>
  ({
    provider: model.provider,
    modelId: model.id,
    thinkingLevel,
    fast,
  }) satisfies AgentSettings;

const sendWithImages = ({ actions, take }: ChatCommandOptions, content: string) => {
  const { images, requestId } = take();

  return actions.send(content, requestId, { images });
};

const workflowCommands = (options: ChatCommandOptions): SlashCommand[] => {
  const { snapshot, actions, run } = options;
  const { ticket } = snapshot;

  if (isChat(ticket)) {
    if (!ticket.repository || ticket.workspace) return [];

    return [
      {
        name: 'worktree',
        ...SLASH_COMMANDS.worktree,
        run: (branch) => {
          if (!BRANCH_NAME.test(branch)) return;

          run(() =>
            sendWithImages(options, fillSlashTemplate(SLASH_COMMANDS.worktree.prompt, { branch })),
          );
        },
      },
    ];
  }

  const next = ticket.mode === 'auto' ? 'manual' : 'auto';

  return [
    ...(ticket.status === 'approval'
      ? [
          {
            name: 'approve',
            description: fillSlashTemplate(SLASH_COMMANDS.approve.description, {
              stage: stageNameOf(ticket, ticket.stage),
            }),
            run: () => run(() => actions.approve(ticket.stage)),
          },
        ]
      : []),
    { name: next, ...SLASH_COMMANDS[next], run: () => run(() => actions.mode(next)) },
  ];
};

const modelCommands = ({
  snapshot,
  actions,
  store,
  run,
  say,
  models,
  showThinking,
}: ChatCommandOptions) => {
  const { agent } = snapshot;

  const commands: SlashCommand[] = [
    thinkingCommand({
      levels: agent.model.thinkingLevels,
      current: agent.thinkingLevel,
      show: (on) => run(() => showThinking(on)),
      setLevel: (thinkingLevel) =>
        run(() => actions.settings({ ...settingsOf(agent), thinkingLevel })),
      say,
    }),
    {
      name: 'model',
      argument: '[model]',
      description: `${SLASH_COMMANDS.model.description} (now ${agent.model.name})`,
      run: (typed) => {
        const model = findModel(models, typed);
        const settings = model && settingsForModel(model, agent.thinkingLevel);

        if (settings) run(() => actions.settings(settings));
        else store.getState().open('model');
      },
    },
  ];

  if (!agent.model.fast) return commands;

  return [
    ...commands,
    {
      name: 'fast',
      description: fillSlashTemplate(SLASH_COMMANDS.fast.description, {
        state: agent.fast ? 'off' : 'on',
      }),
      run: () => run(() => actions.settings({ ...settingsOf(agent), fast: !agent.fast })),
    },
  ];
};

const asideCommand = ({ snapshot, actions, store, run, say, take }: ChatCommandOptions) => ({
  name: 'btw',
  ...SLASH_COMMANDS.btw,
  run: (question: string) => {
    const { key: parent, summary, repository } = snapshot.ticket;

    if (!question) return;

    run(async () => {
      const { key } = await actions.aside(question, repository, take().images);

      store.getState().aside(key, { key: parent, summary });

      if (!enterSideChat(store, key, parent)) say(SIDE_CHAT_READY);
    });
  },
});

const SECTIONS = ['todos', 'agents'];

const sectionsCommand = ({ snapshot, store, tall }: ChatCommandOptions) => {
  const { todos = [], agents = [] } = snapshot;
  const { folds, fold } = store.getState();
  const helpers = agents.filter(({ council }) => !council);

  const open: Record<string, boolean> = {
    todos: !todos.length || (folds.checklist ?? checklistOpens(todos, tall)),
    agents: !helpers.length || (folds.agents ?? (tall && agentsWorking(helpers) > 0)),
  };

  return progressCommand(SECTIONS, {
    isClosed: (section) => !open[section],
    close: (section, closed) => fold({ [section === 'todos' ? 'checklist' : section]: !closed }),
  });
};

const openCommands = (options: ChatCommandOptions): SlashCommand[] => {
  const { snapshot, store, browse, links } = options;
  const directory = conversationDirectory(snapshot.ticket);
  const pull = links?.github.state === 'available' ? links.github.url : undefined;
  const jira = links?.jira.state === 'available' ? links.jira.url : undefined;

  return [
    { name: 'context', ...SLASH_COMMANDS.context, run: () => store.getState().open('usage') },
    ...(directory ? [{ ...CODE_COMMAND, run: () => browse(codePage(directory)) }] : []),
    {
      name: 'diff',
      description: 'Show what changed',
      run: () => store.getState().showTab('changes'),
    },
    ...(pull ? [{ name: 'pr', ...SLASH_COMMANDS.pr, run: () => browse(pullPage(pull)) }] : []),
    ...(jira ? [{ name: 'jira', ...SLASH_COMMANDS.jira, run: () => browse(jiraPage(jira)) }] : []),
    { name: 'resume', ...SLASH_COMMANDS.resume, run: () => store.getState().open('palette') },
    sectionsCommand(options),
    ...(hasRepository(snapshot.ticket)
      ? [
          {
            name: 'fork',
            description: 'Fork this conversation to Pi',
            run: () => store.getState().open('fork'),
          },
        ]
      : []),
  ];
};

export const chatCommands = (options: ChatCommandOptions): SlashCommand[] => {
  const { snapshot, actions, store, run, copy, quit, box, skills } = options;
  const { ticket } = snapshot;

  const lastReply = snapshot.messages.findLast(
    ({ role, thinking, text }) => role === 'assistant' && thinking === undefined && text,
  )?.text;

  return [
    { name: 'new', ...SLASH_COMMANDS.new, run: () => store.getState().newChat() },
    ...workflowCommands(options),
    {
      name: 'todo',
      ...SLASH_COMMANDS.todo,
      run: (subject) => {
        if (subject) run(() => actions.todo(subject));
      },
    },
    asideCommand(options),
    {
      name: 'compact',
      ...SLASH_COMMANDS.compact,
      run: (focus) => run(() => actions.compact(focus)),
    },
    ...modelCommands(options),
    ...(ticket.status === 'running'
      ? [{ name: 'stop', ...SLASH_COMMANDS.stop, run: () => run(actions.stop) }]
      : []),
    ...(lastReply ? [{ name: 'copy', ...SLASH_COMMANDS.copy, run: () => copy(lastReply) }] : []),
    ...openCommands(options),
    ...box,
    { name: 'theme', description: 'Change the theme', run: () => store.getState().open('theme') },
    { name: 'keys', description: 'Show the keys', run: () => store.getState().setLeader(true) },
    { name: 'quit', description: 'Leave, and let the chat carry on', run: quit },
    ...skillCommands(skills, (name, request) =>
      run(() => sendWithImages(options, skillCommand(name, request))),
    ),
  ];
};
