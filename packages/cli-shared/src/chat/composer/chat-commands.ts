import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { isChat, stageNameOf } from '@visor/shared/chats/ticket';
import {
  fillSlashTemplate,
  readThinkingCommand,
  skillCommands,
  SLASH_COMMANDS,
} from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import { BRANCH_NAME } from '@visor/shared/github/github';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { AgentSettings, ModelOption } from '@visor/shared/models/model-options';
import { findModel } from '@visor/shared/models/model-search';
import { settingsForModel } from '@visor/shared/models/model-settings';
import { skillCommand } from '@visor/shared/skills/skill-block';

import type { ConversationActions } from '../backend/actions';
import type { ChatStore } from '../screen/store';
import type { Skill } from '../suggestions/useSkills';

type ChatCommandOptions = {
  snapshot: ConversationSnapshot;
  actions: ConversationActions;
  store: ChatStore;
  run: (action: () => Promise<unknown>) => void;
  say: (message: string) => void;
  copy: (text: string) => void;
  quit: () => void;
  images: () => ImageAttachment[];
  box: readonly SlashCommand[];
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

const sendWithImages = ({ actions, images }: ChatCommandOptions, content: string) =>
  actions.send(content, [], undefined, images());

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

const modelCommands = ({ snapshot, actions, store, run, say, models }: ChatCommandOptions) => {
  const { agent } = snapshot;

  const commands: SlashCommand[] = [
    {
      name: 'thinking',
      argument: '[level]',
      description: `Set the thinking level (now ${agent.thinkingLevel})`,
      run: (typed) => {
        const command = readThinkingCommand(typed, agent.model.thinkingLevels);

        if (command.kind === 'unknown') return say(command.message);

        if (command.kind !== 'level') return store.getState().open('thinking');

        run(() => actions.settings({ ...settingsOf(agent), thinkingLevel: command.level }));
      },
    },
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

const asideCommand = ({ snapshot, actions, store, run, images }: ChatCommandOptions) => ({
  name: 'btw',
  ...SLASH_COMMANDS.btw,
  run: (question: string) => {
    if (!question) return;

    run(async () => {
      const { key } = await actions.aside(question, snapshot.ticket.repository, images());

      store.getState().openChat(key);
    });
  },
});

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
    {
      name: 'context',
      ...SLASH_COMMANDS.context,
      run: () => store.getState().showTab('details'),
    },
    {
      name: 'diff',
      description: 'Show what changed',
      run: () => store.getState().showTab('changes'),
    },
    { name: 'resume', ...SLASH_COMMANDS.resume, run: () => store.getState().open('palette') },
    ...box,
    { name: 'theme', description: 'Change the theme', run: () => store.getState().open('theme') },
    { name: 'keys', description: 'Show the keys', run: () => store.getState().setLeader(true) },
    { name: 'quit', description: 'Leave, and let the chat carry on', run: quit },
    ...skillCommands(skills, (name, request) =>
      run(() => sendWithImages(options, skillCommand(name, request))),
    ),
  ];
};
