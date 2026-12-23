import { jiraTarget } from '@visor/cli-shared/navigation/useOpenLink';
import type { useOpenLink } from '@visor/cli-shared/navigation/useOpenLink';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { canForkToPi } from '@visor/shared/chats/pi-handoff';
import type { TicketExternalLinks } from '@visor/shared/ci/view';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { conversationCommands } from '@visor/shared/composer/conversation-commands';
import { progressCommand } from '@visor/shared/composer/progress-command';
import { skillCommands } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import type { AgentSettings, ModelOption, ThinkingLevel } from '@visor/shared/models/model-options';
import { settingsForModel } from '@visor/shared/models/model-settings';
import { codePage } from '@visor/shared/navigation/web-shell';
import { skillCommand } from '@visor/shared/skills/skill-block';

import { agentsWorking } from '../agents/agent-look';
import type { ConversationActions } from '../backend/actions';
import { AGENT_LIST, CHECKLIST, dockOpens } from '../dock/dock-list';
import { todosLeft } from '../dock/todo-marks';
import { enterChat, startedNotice } from '../screen/enter-chat';
import type { Outgoing } from '../screen/outgoing';
import type { ChatStore } from '../screen/store';
import type { Skill } from '../suggestions/useSkills';

type ChatCommandOptions = {
  snapshot: ConversationSnapshot;
  actions: ConversationActions;
  stop?: () => Promise<unknown>;
  store: ChatStore;
  run: (action: () => Promise<unknown>) => void;
  say: (message: string) => void;
  copy: (text: string) => void;
  take: Outgoing['take'];
  box: readonly SlashCommand[];
  openLink: ReturnType<typeof useOpenLink>;
  showThinking: (on?: boolean) => Promise<void>;
  links?: TicketExternalLinks;
  tall: boolean;
  skills: readonly Skill[];
  models?: readonly ModelOption[];
};

const askAside = (
  { snapshot, actions, store, run, say, take }: ChatCommandOptions,
  question: string,
) => {
  const { key: parent, summary, repository } = snapshot.ticket;

  run(async () => {
    const { key } = await actions.aside(take(question), repository);

    store.getState().aside(key, { key: parent, summary });

    if (!enterChat(store, { to: key, from: parent })) say(startedNotice('side chat'));
  });
};

const SECTIONS: Record<string, string> = { todos: CHECKLIST, agents: AGENT_LIST };

const sectionsCommand = ({ snapshot, store, tall }: ChatCommandOptions) => {
  const { todos = [], agents = [] } = snapshot;
  const { folds, fold } = store.getState();
  const helpers = agents.filter(({ council }) => !council);

  const open: Record<string, boolean> = {
    todos: !todos.length || dockOpens(todosLeft(todos), tall, folds[CHECKLIST]),
    agents: !helpers.length || dockOpens(agentsWorking(helpers) > 0, tall, folds[AGENT_LIST]),
  };

  return progressCommand(Object.keys(SECTIONS), {
    isClosed: (section) => !open[section],
    close: (section, closed) => fold({ [SECTIONS[section] ?? section]: !closed }),
  });
};

const linkRuns = ({ snapshot, openLink, links }: ChatCommandOptions) => {
  const directory = conversationDirectory(snapshot.ticket);
  const pull = links?.github.state === 'available' ? links.github.url : undefined;
  const jira = links?.jira.state === 'available' ? links.jira.url : undefined;

  return {
    code: directory ? () => openLink(codePage(directory)) : undefined,
    pr: pull ? () => openLink(pull) : undefined,
    jira: jira ? () => openLink(jiraTarget(jira) ?? jira) : undefined,
  };
};

const agentRuns = ({ snapshot, actions, store, run, say, showThinking }: ChatCommandOptions) => {
  const { agent } = snapshot;

  const settings = {
    provider: agent.model.provider,
    modelId: agent.model.id,
    thinkingLevel: agent.thinkingLevel,
    fast: agent.fast,
  } satisfies AgentSettings;

  return {
    thinking: {
      show: (on?: boolean) => run(() => showThinking(on)),
      setLevel: (thinkingLevel: ThinkingLevel) =>
        run(() => actions.settings({ ...settings, thinkingLevel })),
      say,
    },
    setModel: (model?: ModelOption) => {
      const picked = model && settingsForModel(model, agent.thinkingLevel);

      if (picked) run(() => actions.settings(picked));
      else store.getState().open('model');
    },
    toggleFast: agent.model.fast
      ? () => run(() => actions.settings({ ...settings, fast: !agent.fast }))
      : undefined,
  };
};

export const chatCommands = (options: ChatCommandOptions): SlashCommand[] => {
  const { snapshot, actions, stop, store, run, copy, box, skills, models, take } = options;
  const { ticket, agent, messages } = snapshot;
  const { open, newChat, showTab } = store.getState();
  const send = (content: string) => run(() => actions.send(take(content)));

  const lastReply = messages.findLast(
    ({ role, thinking, text }) => role === 'assistant' && thinking === undefined && text,
  )?.text;

  return [
    ...conversationCommands(
      { ticket, agent, models },
      {
        new: () => newChat(),
        approve: () => run(() => actions.approve(ticket.stage)),
        setMode: (mode) => run(() => actions.mode(mode)),
        moveToWorktree: send,
        todo: (subject) => run(() => actions.todo(subject)),
        btw: (question) => askAside(options, question),
        compact: (focus) => run(() => actions.compact(focus)),
        stop: stop && (() => run(stop)),
        copy: lastReply ? () => copy(lastReply) : undefined,
        context: () => open('context'),
        diff: () => showTab('changes'),
        fork: () => open('fork'),
        resume: () => open('palette'),
        ...agentRuns(options),
        ...linkRuns(options),
      },
    ).filter(({ name }) => name !== 'fork' || canForkToPi(ticket)),
    sectionsCommand(options),
    ...box,
    ...skillCommands(skills, (name, request) => send(skillCommand(name, request))),
  ];
};
