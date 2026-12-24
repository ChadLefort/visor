import * as z from 'zod/mini';

import type { CouncilDefinition } from '../agents/council';
import { AGENT_COLORS, StageAgentProgressSchema } from '../agents/stage-agents';
import type { StageAgentProgress } from '../agents/stage-agents';
import type { HandOffInput } from '../chats/hand-offs';
import type { LinkMember, LinkView, RemoteChat } from '../link/link';
import { ModelChoiceSchema, modelReference, parseModelReference } from '../models/model-options';
import type { AgentSettings, ModelOption, ThinkingLevel } from '../models/model-options';
import { chooseThinkingLevel } from '../models/model-thinking';
import type { WorkflowChoice } from '../workflow/workflow-config';

export type MentionInstance = Pick<LinkMember, 'name' | 'url' | 'color' | 'icon'>;

export const MentionAgentDefinitionSchema = z.object({
  name: z.string().check(z.minLength(1), z.maxLength(200)),
  description: z.string().check(z.maxLength(6000)),
  source: z.enum(['global', 'project']),
  color: z.optional(z.enum(AGENT_COLORS)),
  icon: z.optional(z.string().check(z.maxLength(8))),
  model: z.optional(z.string().check(z.maxLength(300))),
});

export type MentionAgentDefinition = z.infer<typeof MentionAgentDefinitionSchema>;

export const MentionAgentDefinitionsSchema = z.array(MentionAgentDefinitionSchema);

export type MentionConversation = {
  instance: MentionInstance;
  key: string;
  summary: string;
  number: number;
  model?: string;
  status?: 'running' | 'done';
  archived?: true;
};

export type MentionSources = {
  instances: readonly MentionInstance[];
  conversations?: readonly MentionConversation[];
  models: readonly ModelOption[];
  /** Models the pickers leave out: a mention naming one exactly still finds it, the menu doesn't. */
  hidden?: readonly ModelOption[];
  agents?: readonly StageAgentProgress[];
  definitions?: readonly MentionAgentDefinition[];
  files?: readonly string[];
  workflows?: readonly WorkflowChoice[];
  councils?: readonly CouncilChoice[];
};

export type CouncilChoice = { name: string; description?: string; problem?: string };

export type Mention =
  | { kind: 'instance'; instance: MentionInstance }
  | { kind: 'conversation'; conversation: MentionConversation }
  | { kind: 'model'; model: ModelOption; thinkingLevel?: ThinkingLevel }
  | { kind: 'agent'; agent: StageAgentProgress }
  | { kind: 'file'; path: string }
  | { kind: 'definition'; definition: MentionAgentDefinition }
  | { kind: 'workflow'; workflow: WorkflowChoice }
  | { kind: 'council'; council: CouncilChoice }
  | { kind: 'new-agent' };

export const councilChoices = (councils: readonly CouncilDefinition[]): CouncilChoice[] =>
  councils.map(({ name, description, problem }) => ({
    name,
    ...(description ? { description } : {}),
    ...(problem ? { problem } : {}),
  }));

export const instanceHandle = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}._-]+/gu, '-')
    .replaceAll(/^-+|(?<!-)-+$/g, '');

// oxlint-disable-next-line visor/comments -- what a VM's own Visor is linked to
/** The instances a chat can reach. One in a VM reaches none: the VM's own Visor is linked to nothing. */
export const otherInstances = (view: LinkView): readonly MentionInstance[] =>
  view.linked ? view.members.filter((member) => member.url !== view.self) : [];

export const mentionInstances = (view: LinkView, vm?: string): readonly MentionInstance[] =>
  vm === undefined ? [...otherInstances(view), ...(view.vms ?? [])] : (view.forVms?.[vm] ?? []);

export const mentionConversations = (
  chats: readonly RemoteChat[],
  instances: readonly MentionInstance[],
  models: readonly ModelOption[],
): MentionConversation[] =>
  chats.map(({ instance, key, summary, number, state }) => {
    const model = models.find((item) => modelReference(item.provider, item.id) === state?.model);

    return {
      instance: instances.find((item) => item.url === instance.url) ?? instance,
      key,
      summary,
      number,
      ...(state?.model ? { model: model?.name ?? state.model } : {}),
      ...(state ? { status: state.status === 'running' ? 'running' : 'done' } : {}),
      ...(state?.archived ? { archived: true } : {}),
    };
  });

export const modelToken = (model: Pick<ModelOption, 'provider' | 'id'>, level?: ThinkingLevel) =>
  `@${modelReference(model.provider, model.id, level)}`;

export const instanceToken = (instance: Pick<MentionInstance, 'name'>) =>
  `@${instanceHandle(instance.name)}`;

export const definitionToken = (definition: Pick<MentionAgentDefinition, 'name'>) =>
  `@${instanceHandle(definition.name)}`;

export const conversationToken = (conversation: Pick<MentionConversation, 'instance' | 'number'>) =>
  `${instanceToken(conversation.instance)}:${conversation.number}`;

const AGENT = 'agent:';

export const agentToken = (agent: Pick<StageAgentProgress, 'id'>) => `@${AGENT}${agent.id}`;

export const WORKFLOW_PREFIX = 'workflow:';

export const workflowToken = (workflow: Pick<WorkflowChoice, 'id'>) =>
  `@${WORKFLOW_PREFIX}${workflow.id}`;

export const COUNCIL_PREFIX = 'council:';

export const councilToken = (council: Pick<CouncilChoice, 'name'>) =>
  `@${COUNCIL_PREFIX}${council.name}`;

const resolveModel = (
  token: string,
  models: MentionSources['models'],
  hidden: NonNullable<MentionSources['hidden']>,
) => {
  const parsed = parseModelReference(token);

  if (!parsed) return undefined;

  const matchModel = (item: ModelOption) =>
    item.provider === parsed.provider && item.id === parsed.modelId;

  const model = models.find(matchModel) ?? hidden.find(matchModel);

  if (!model || (parsed.thinkingLevel && !model.thinkingLevels.includes(parsed.thinkingLevel))) {
    return undefined;
  }

  return parsed.thinkingLevel
    ? ({ kind: 'model', model, thinkingLevel: parsed.thinkingLevel } as const)
    : ({ kind: 'model', model } as const);
};

const resolveToken = (
  token: string,
  {
    instances,
    models,
    hidden = [],
    agents = [],
    definitions = [],
    conversations = [],
    workflows = [],
    councils = [],
  }: MentionSources,
) => {
  if (token.toLowerCase() === 'subagent') return { kind: 'new-agent' } as const;

  if (token.startsWith(COUNCIL_PREFIX)) {
    const name = token.slice(COUNCIL_PREFIX.length).toLowerCase();
    const council = councils.find((item) => item.name.toLowerCase() === name);

    return council ? ({ kind: 'council', council } as const) : undefined;
  }

  if (token.startsWith(WORKFLOW_PREFIX)) {
    const workflow = workflows.find((item) => item.id === token.slice(WORKFLOW_PREFIX.length));

    return workflow ? ({ kind: 'workflow', workflow } as const) : undefined;
  }

  if (token.startsWith(AGENT)) {
    const agent = agents.find((item) => item.id === token.slice(AGENT.length));

    return agent ? ({ kind: 'agent', agent } as const) : undefined;
  }

  if (!token.includes('/') && token.includes(':')) {
    const conversation = conversations.find(
      (item) => conversationToken(item).slice(1) === token.toLowerCase(),
    );

    return conversation ? ({ kind: 'conversation', conversation } as const) : undefined;
  }

  if (!token.includes('/')) {
    const instance = instances.find((item) => instanceHandle(item.name) === token.toLowerCase());

    if (instance) return { kind: 'instance', instance } as const;

    const definition = definitions.find(
      (item) => definitionToken(item).slice(1) === token.toLowerCase(),
    );

    return definition ? ({ kind: 'definition', definition } as const) : undefined;
  }

  return resolveModel(token, models, hidden);
};

export const resolveMention = (
  token: string,
  sources: MentionSources,
): { mention: Mention; length: number } | undefined => {
  // A full stop, colon or bracket after a mention isn't part of it, though a model id can end in
  // a bracket, like `[1m]`.
  for (let length = token.length; length > 0; length--) {
    const mention = resolveToken(token.slice(0, length), sources);

    if (mention) return { mention, length };

    if (!/[.:\]]/.test(token[length - 1] ?? '')) return undefined;
  }

  return undefined;
};

export const MENTION_START = /(?<![^\s([{])@/u;

export const mentionStartsAt = (text: string, at: number) =>
  MENTION_START.exec(text.slice(Math.max(0, at - 1), at + 1))?.index === (at > 0 ? 1 : 0);

export const MENTION_TOKEN = new RegExp(
  `${MENTION_START.source}([\\p{L}\\p{N}][\\p{L}\\p{N}._~+/:[\\]-]*)`,
  'gu',
);

const CODE = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;

export type FoundMention = { from: number; to: number; mention: Mention };

const AFTER = /[\s.,;:!?)\]}]/u;

const matchFileAt = (text: string, at: number, sortedFiles: readonly string[]) =>
  sortedFiles.find(
    (path) =>
      text.startsWith(path, at) &&
      (at + path.length === text.length || AFTER.test(text[at + path.length] ?? '')),
  );

export const fileAt = (text: string, at: number, files: readonly string[]) =>
  matchFileAt(
    text,
    at,
    [...files].sort((first, second) => second.length - first.length),
  );

const fileMentions = (text: string, files: readonly string[]) => {
  if (!files.length) return [];

  const sorted =
    files.length > 1 ? [...files].sort((first, second) => second.length - first.length) : files;

  const found: FoundMention[] = [];

  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    const path = mentionStartsAt(text, at) && matchFileAt(text, at + 1, sorted);

    if (path) found.push({ from: at, to: at + path.length + 1, mention: { kind: 'file', path } });
  }

  return found;
};

export const findMentions = (text: string, sources: MentionSources): FoundMention[] => {
  if (!text.includes('@')) return [];

  const prose = text.replace(CODE, (code) => ' '.repeat(code.length));
  const files = fileMentions(prose, sources.files ?? []);

  const others = [...prose.matchAll(MENTION_TOKEN)].flatMap((match): FoundMention[] => {
    const found = match[1] ? resolveMention(match[1], sources) : undefined;
    const from = match.index;

    if (!found || files.some((file) => file.from <= from && file.to > from)) return [];

    return [{ from, to: from + found.length + 1, mention: found.mention }];
  });

  return [...files, ...others].sort((first, second) => first.from - second.from);
};

const NameSchema = z.string().check(z.maxLength(200));

const MentionedModelSchema = z.extend(ModelChoiceSchema, { name: NameSchema });

const MentionedAgentSchema = z.object({
  id: z.string().check(z.maxLength(100)),
  role: StageAgentProgressSchema.shape.role,
  status: StageAgentProgressSchema.shape.status,
  name: NameSchema,
});

export const MessageMentionsSchema = z.object({
  models: z.array(MentionedModelSchema).check(z.maxLength(10)),
  agents: z.array(MentionedAgentSchema).check(z.maxLength(10)),
});

export type MessageMentions = z.infer<typeof MessageMentionsSchema>;

export type MentionedModel = z.infer<typeof MentionedModelSchema>;

export type MentionedAgent = z.infer<typeof MentionedAgentSchema>;

export const AgentModelSchema = z.object({ agent: z.optional(z.string()), model: z.string() });

export type AgentModel = z.infer<typeof AgentModelSchema>;

export const DelegationSchema = z.object({
  agent: z.optional(z.string()),
  assignment: z.string(),
  model: z.optional(z.string()),
});

export type MessageIntent = {
  switchTo?: AgentSettings;
  definitions?: MentionAgentDefinition[];
  delegate?: z.infer<typeof DelegationSchema>;
  pairs?: AgentModel[];
  handOff?: HandOffInput;
  steer?: StageAgentProgress;
  models: MentionedModel[];
  agents: MentionedAgent[];
  workflow?: WorkflowChoice;
  council?: { name: string; request: string };
};

type ModelMention = { model: ModelOption; thinkingLevel?: ThinkingLevel };

const choiceOf = ({ model, thinkingLevel }: ModelMention) => ({
  provider: model.provider,
  modelId: model.id,
  ...(thinkingLevel ? { thinkingLevel } : {}),
});

const distinctModels = (models: ModelMention[]) => [
  ...new Map(
    models.map((mention) => [modelToken(mention.model, mention.thinkingLevel), mention]),
  ).values(),
];

const handOffOf = (
  instances: MentionInstance[],
  conversations: MentionConversation[],
  models: ModelMention[],
  prompt: string,
): HandOffInput => {
  const [model, ...others] = distinctModels(models);
  const chats = [...new Map(conversations.map(({ instance, key }) => [key, instance.url]))];

  return {
    instances: [...new Set(instances.map(({ url }) => url))],
    ...(chats.length ? { chats: chats.map(([key, url]) => ({ url, key })) } : {}),
    ...(model && !others.length ? { model: choiceOf(model) } : {}),
    prompt,
  };
};

const handsOff = (mention: Mention) =>
  mention.kind === 'instance' || mention.kind === 'conversation';

// A mention as words, so the agent there reads what the owner meant without acting on it again.
const plainMention = (mention: Mention) => {
  if (mention.kind === 'instance') return mention.instance.name;

  if (mention.kind === 'conversation') {
    return `${mention.conversation.instance.name}'s chat "${mention.conversation.summary}"`;
  }

  if (mention.kind === 'agent') return mention.agent.agentName ?? mention.agent.role;

  if (mention.kind === 'file') return mention.path;

  if (mention.kind === 'definition') return mention.definition.name;

  if (mention.kind === 'new-agent') return 'a subagent';

  if (mention.kind === 'workflow') return `the ${mention.workflow.name} workflow`;

  if (mention.kind === 'council') return `the ${mention.council.name} council`;

  return `${mention.model.name}${mention.thinkingLevel ? ` (${mention.thinkingLevel} thinking)` : ''}`;
};

const gapAfter = (text: string, at: number) =>
  at + (/^[\s,]*/.exec(text.slice(at))?.[0].length ?? 0);

const handOffPrompt = (text: string, mentions: readonly FoundMention[]) => {
  let prompt = '';
  let at = 0;
  let lead = gapAfter(text, 0);

  for (const { from, to, mention } of mentions) {
    const leading = from === lead && (handsOff(mention) || mention.kind === 'model');
    const dropped = leading && handsOff(mention);

    prompt += text.slice(at, from) + (dropped ? '' : plainMention(mention));
    at = dropped ? gapAfter(text, to) : to;
    lead = leading ? gapAfter(text, to) : -1;
  }

  return (prompt + text.slice(at)).trim();
};

const switchOf = ({ model, thinkingLevel }: ModelMention, thinking?: ThinkingLevel) => {
  const level = thinkingLevel ?? chooseThinkingLevel(model.thinkingLevels, thinking);

  return level ? { provider: model.provider, modelId: model.id, thinkingLevel: level } : undefined;
};

const agentOf = ({ id, role, status, agentName }: StageAgentProgress): MentionedAgent => ({
  id,
  role,
  status,
  name: agentName ?? role,
});

const startsAgent = (mention: Mention) =>
  mention.kind === 'definition' || mention.kind === 'new-agent';

type FoundModel = FoundMention & { mention: Extract<Mention, { kind: 'model' }> };

const besides = (text: string, first: FoundMention, second: FoundMention) =>
  !text.slice(first.to, second.from).trim();

const isModel = (found?: FoundMention): found is FoundModel => found?.mention.kind === 'model';

const pathOf = ({ mention }: FoundModel) =>
  modelReference(mention.model.provider, mention.model.id, mention.thinkingLevel);

const pairsOf = (text: string, mentions: readonly FoundMention[]) => {
  const pairs = new Map<FoundMention, FoundModel>();
  const taken = new Set<FoundMention>();

  const free = (found?: FoundMention): found is FoundModel => isModel(found) && !taken.has(found);

  mentions.forEach((found, index) => {
    const [before, after] = [mentions[index - 1], mentions[index + 1]];

    if (!startsAgent(found.mention)) return;

    const model =
      free(after) && besides(text, found, after)
        ? after
        : free(before) && besides(text, before, found)
          ? before
          : undefined;

    if (!model) return;

    pairs.set(found, model);
    taken.add(model);
  });

  return pairs;
};

type Pairs = ReturnType<typeof pairsOf>;

const looseModel = (mentions: readonly FoundMention[], pairs: Pairs) => {
  const taken = new Set<FoundMention>(pairs.values());

  const paths = new Set(
    mentions.flatMap((found) => (isModel(found) && !taken.has(found) ? [pathOf(found)] : [])),
  );

  return paths.size === 1 ? [...paths][0] : undefined;
};

const delegationOf = (text: string, mentions: readonly FoundMention[], pairs: Pairs) => {
  const [first, second] = mentions;

  if (!first || first.from !== text.search(/\S/)) return undefined;

  const agent = startsAgent(first.mention)
    ? first
    : second && pairs.get(second) === first
      ? second
      : undefined;

  const model = agent && pairs.get(agent);
  const assignment = agent ? text.slice(Math.max(agent.to, model?.to ?? 0)).trim() : '';

  if (!agent || !assignment) return undefined;

  const path = model ? pathOf(model) : looseModel(mentions, pairs);

  return {
    ...(agent.mention.kind === 'definition' ? { agent: agent.mention.definition.name } : {}),
    assignment,
    ...(path ? { model: path } : {}),
  };
};

const namedPairs = (pairs: Pairs, lead?: FoundMention): AgentModel[] =>
  [...pairs]
    .filter(([agent, model]) => agent !== lead && model !== lead)
    .map(([{ mention }, model]) => ({
      ...(mention.kind === 'definition' ? { agent: mention.definition.name } : {}),
      model: pathOf(model),
    }));

const councilOf = (text: string, mentions: readonly FoundMention[]) => {
  const found = mentions.find(({ mention }) => mention.kind === 'council');

  if (found?.mention.kind !== 'council') return undefined;

  const request = `${text.slice(0, found.from).trimEnd()} ${text.slice(found.to).trimStart()}`;

  return { name: found.mention.council.name, request: request.trim() };
};

export const messageIntent = (
  text: string,
  sources: MentionSources,
  thinking?: ThinkingLevel,
): MessageIntent => {
  const mentions = findMentions(text, sources);
  const found = mentions.map(({ mention }) => mention);
  const first = mentions[0];
  const lead = first?.from === text.search(/\S/) ? first.mention : undefined;

  const instances = found.flatMap((mention) =>
    mention.kind === 'instance' ? [mention.instance] : [],
  );

  const conversations = found.flatMap((mention) =>
    mention.kind === 'conversation' ? [mention.conversation] : [],
  );

  const models = found.flatMap((mention) => (mention.kind === 'model' ? [mention] : []));
  const agents = found.flatMap((mention) => (mention.kind === 'agent' ? [mention.agent] : []));

  const [workflow] = found.flatMap((mention) =>
    mention.kind === 'workflow' ? [mention.workflow] : [],
  );

  if (instances.length || conversations.length) {
    const prompt = handOffPrompt(text, mentions);

    return {
      ...(prompt ? { handOff: handOffOf(instances, conversations, models, prompt) } : {}),
      models: [],
      agents: [...new Set(agents)].map(agentOf),
    };
  }

  const pairs = pairsOf(text, mentions);
  const delegate = delegationOf(text, mentions, pairs);
  const paired = namedPairs(pairs, lead && first);
  const switching = lead?.kind === 'model' && !delegate ? lead : undefined;
  const steer = lead?.kind === 'agent' ? lead.agent : undefined;
  const switchTo = switching && switchOf(switching, thinking);
  const council = councilOf(text, mentions);

  const definitions = found.flatMap((mention) =>
    mention.kind === 'definition' ? [mention.definition] : [],
  );

  return {
    ...(workflow ? { workflow } : {}),
    ...(council ? { council } : {}),
    ...(definitions.length ? { definitions: [...new Set(definitions)] } : {}),
    ...(delegate ? { delegate } : {}),
    ...(paired.length ? { pairs: paired } : {}),
    ...(switchTo ? { switchTo } : {}),
    ...(steer ? { steer } : {}),
    models: distinctModels(models.filter((mention) => mention !== switching)).map((mention) => ({
      ...choiceOf(mention),
      name: mention.model.name,
    })),
    agents: [...new Set(agents.filter((agent) => agent !== steer))].map(agentOf),
  };
};

type CurrentModel = { model: Pick<ModelOption, 'provider' | 'id'>; thinkingLevel: ThinkingLevel };

export const sentWith = (
  { switchTo, handOff, models, agents }: MessageIntent,
  current?: CurrentModel,
) => {
  const same =
    switchTo?.provider === current?.model.provider &&
    switchTo?.modelId === current?.model.id &&
    switchTo?.thinkingLevel === current?.thinkingLevel;

  return {
    ...(switchTo && !same ? { agent: switchTo } : {}),
    ...(handOff ? { handOff } : {}),
    ...(models.length || agents.length ? { mentions: { models, agents } } : {}),
  };
};
