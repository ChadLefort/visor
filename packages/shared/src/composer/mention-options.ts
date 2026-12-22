import type { StageAgentProgress } from '../agents/stage-agents';
import type { FileMention } from '../code/file-mentions';
import { modelReference, parseModelReference } from '../models/model-options';
import type { ModelOption, ThinkingLevel } from '../models/model-options';
import { modelMatches } from '../models/model-search';
import type { WorkflowChoice } from '../workflow/workflow-config';
import {
  agentToken,
  conversationToken,
  COUNCIL_PREFIX,
  councilToken,
  definitionToken,
  findMentions,
  instanceHandle,
  instanceToken,
  modelToken,
  WORKFLOW_PREFIX,
  workflowToken,
} from './mentions';
import type {
  CouncilChoice,
  Mention,
  MentionAgentDefinition,
  MentionConversation,
  MentionInstance,
  MentionSources,
} from './mentions';

export type MentionOption =
  | (Exclude<Mention, { kind: 'file' }> & {
      insert: string;
      levelsNext?: true;
    })
  /** Leaves the subagent before it on the model it runs on anyway, which `model` names. */
  | { kind: 'own-model'; model: string; insert: string };

export type MentionItem = MentionOption | Extract<Mention, { kind: 'file' }>;

const MAX_MODELS = 8;

// Letters and digits only, so `opus-5.5` finds Claude Opus 5.5 by its name or its id.
const squash = (text: string) => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '');

const pathOf = (model: ModelOption) => modelReference(model.provider, model.id);

const modelRow = (model: ModelOption, thinkingLevel?: ThinkingLevel): MentionOption => ({
  kind: 'model',
  model,
  ...(thinkingLevel ? { thinkingLevel } : {}),
  insert: `${modelToken(model, thinkingLevel)} `,
});

const levelRows = (model: ModelOption, prefix?: string) => [
  ...(prefix === undefined ? [modelRow(model)] : []),
  ...model.thinkingLevels
    .filter((level) => prefix === undefined || level.startsWith(prefix))
    .map((level) => modelRow(model, level)),
];

// Each squashed apart, so a query can't run from one into the next.
const searchText = (...texts: string[]) => texts.map(squash).join(' ');

const modelOptions = (models: readonly ModelOption[], wanted: string, level?: string) => {
  const found = models
    .filter((model) => modelMatches(model, wanted, 'handle'))
    .slice(0, MAX_MODELS);

  if (level !== undefined) {
    return found
      .flatMap((model) =>
        model.thinkingLevels
          .filter((option) => option.startsWith(level))
          .map((option) => modelRow(model, option)),
      )
      .slice(0, MAX_MODELS);
  }

  return found.map((model) =>
    model.thinkingLevels.length
      ? { kind: 'model' as const, model, insert: modelToken(model), levelsNext: true as const }
      : modelRow(model),
  );
};

const conversationRow = (conversation: MentionConversation) => ({
  kind: 'conversation' as const,
  conversation,
  insert: `${conversationToken(conversation)} `,
});

const instanceOptions = (
  instances: readonly MentionInstance[],
  conversations: readonly MentionConversation[],
  wanted: string,
) =>
  instances.flatMap((instance) => {
    const named = squash(instance.name).includes(wanted);

    const chats = conversations.filter(
      (conversation) =>
        conversation.instance.url === instance.url &&
        (named || squash(conversation.summary).includes(wanted)),
    );

    return named || chats.length
      ? [
          { kind: 'instance' as const, instance, insert: `${instanceToken(instance)} ` },
          ...chats.map(conversationRow),
        ]
      : [];
  });

const instanceConversations = (
  conversations: readonly MentionConversation[],
  handle: string,
  number: string,
) => {
  const chats = conversations.filter(
    (conversation) => instanceHandle(conversation.instance.name) === handle.toLowerCase(),
  );

  return chats.length
    ? chats
        .filter((conversation) => String(conversation.number).startsWith(number))
        .map(conversationRow)
    : undefined;
};

const agentOptions = (agents: readonly StageAgentProgress[], wanted: string) =>
  agents
    .filter((agent) => {
      const text = searchText(agent.agentName ?? '', agent.role, agent.id);

      return text.includes(wanted);
    })
    .map((agent) => ({ kind: 'agent' as const, agent, insert: `${agentToken(agent)} ` }));

const definitionOptions = (definitions: readonly MentionAgentDefinition[], wanted: string) =>
  definitions
    .filter((definition) => {
      const text = searchText(definition.name, definition.description);

      return text.includes(wanted);
    })
    .map((definition) => ({
      kind: 'definition' as const,
      definition,
      insert: `${definitionToken(definition)} `,
    }));

const workflowOptions = (workflows: readonly WorkflowChoice[], wanted: string) =>
  workflows
    .filter((workflow) => searchText(workflow.name, workflow.id, WORKFLOW_PREFIX).includes(wanted))
    .map((workflow) => ({
      kind: 'workflow' as const,
      workflow,
      insert: `${workflowToken(workflow)} `,
    }));

const councilOptions = (councils: readonly CouncilChoice[], wanted: string) =>
  councils
    .filter((council) =>
      searchText(council.name, council.description ?? '', COUNCIL_PREFIX).includes(wanted),
    )
    .map((council) => ({ kind: 'council' as const, council, insert: `${councilToken(council)} ` }));

const prefixedOptions = (
  name: string,
  level: string | undefined,
  { workflows = [], councils = [] }: MentionSources,
) => {
  if (level === undefined) return undefined;

  const prefix = `${name}:`;

  if (prefix === WORKFLOW_PREFIX) return workflowOptions(workflows, squash(level));

  if (prefix === COUNCIL_PREFIX) return councilOptions(councils, squash(level));
};

type AgentMention = Extract<Mention, { kind: 'definition' | 'new-agent' }>;

export const agentBefore = (text: string, at: number, sources: MentionSources) => {
  const last = findMentions(text.slice(0, at), sources).at(-1);
  const mention = last && !text.slice(last.to, at).trim() ? last.mention : undefined;

  return mention?.kind === 'definition' || mention?.kind === 'new-agent' ? mention : undefined;
};

const ownModel = (agent: AgentMention, { models, hidden = [] }: MentionSources) => {
  const path = agent.kind === 'definition' ? agent.definition.model : undefined;
  const parsed = path && parseModelReference(path);

  if (!path || !parsed) return "This conversation's model";

  const model = [...models, ...hidden].find(
    (item) => item.provider === parsed.provider && item.id === parsed.modelId,
  );

  return [model?.name ?? path, model && parsed.thinkingLevel].filter(Boolean).join(' · ');
};

const agentModels = (agent: AgentMention, sources: MentionSources) => ({
  options: [
    { kind: 'own-model' as const, model: ownModel(agent, sources), insert: '' },
    ...modelOptions(sources.models, ''),
  ],
  modelsFor: agent.kind === 'definition' ? agent.definition.name : 'New subagent',
});

export const mentionOptions = (
  query: string,
  sources: MentionSources,
  agent?: AgentMention,
): { options: MentionOption[]; levelsOf?: ModelOption; modelsFor?: string } => {
  const {
    instances,
    models,
    agents = [],
    definitions = [],
    conversations = [],
    workflows = [],
    councils = [],
  } = sources;

  const colon = query.lastIndexOf(':');
  const level = colon > 0 ? query.slice(colon + 1) : undefined;
  const name = colon > 0 ? query.slice(0, colon) : query;
  const whole = models.find((model) => pathOf(model) === query);
  const picked = whole ?? models.find((model) => pathOf(model) === name);

  if (picked) return { options: levelRows(picked, whole ? undefined : level), levelsOf: picked };

  if (agent && !query) return agentModels(agent, sources);

  const wanted = squash(name);

  const started =
    level === undefined ? undefined : instanceConversations(conversations, name, level);

  if (started) return { options: started };

  const prefixed = prefixedOptions(name, level, sources);

  if (prefixed) return { options: prefixed };

  if (level !== undefined) return { options: modelOptions(models, wanted, level) };

  return {
    options: [
      ...instanceOptions(instances, conversations, wanted),
      ...agentOptions(agents, wanted),
      ...definitionOptions(definitions, wanted),
      ...(searchText('New subagent', 'general helper').includes(wanted)
        ? [{ kind: 'new-agent' as const, insert: '@subagent ' }]
        : []),
      ...workflowOptions(workflows, wanted),
      ...councilOptions(councils, wanted),
      ...modelOptions(models, wanted),
    ],
  };
};

const fileRank = (query: string, path: string) => {
  const wanted = query.toLowerCase();
  const text = path.toLowerCase();
  const name = text.slice(text.lastIndexOf('/') + 1);

  if (!wanted || name === wanted || text === wanted) return 0;

  if (name.startsWith(wanted) || text.startsWith(wanted)) return 1;

  if (text.split('/').some((part) => part.startsWith(wanted))) return 2;

  if (text.includes(wanted)) return 3;

  let at = 0;

  for (const letter of text) if (letter === wanted[at]) at++;

  return at === wanted.length ? 4 : undefined;
};

export const rankFiles = <File extends { path: string }>(query: string, files: File[]) =>
  files
    .map((file, index) => ({ file, index, rank: fileRank(query, file.path) }))
    .flatMap(({ file, index, rank }) => (rank === undefined ? [] : [{ file, index, rank }]))
    .sort((first, second) => first.rank - second.rank || first.index - second.index)
    .map(({ file }) => file);

export const mentionedFiles = (content: string, files: readonly FileMention[]) => {
  const paths = files.map((file) => file.path);

  const named = new Set(
    findMentions(content, { instances: [], models: [], files: paths }).map(({ mention }) =>
      mention.kind === 'file' ? mention.path : '',
    ),
  );

  return files.filter((file) => named.has(file.path));
};
