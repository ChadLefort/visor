import * as z from 'zod/mini';

import type { HandOffInput } from './hand-offs';
import type { LinkMember, LinkView } from './link';
import { chooseThinkingLevel } from './models/model-thinking';
import { AGENT_COLORS, type StageAgentProgress, StageAgentProgressSchema } from './stage-agents';
import {
  type AgentSettings,
  ModelChoiceSchema,
  type ModelOption,
  THINKING_LEVELS,
  type ThinkingLevel,
} from './types';
import type { WorkflowChoice } from './workflow-config';

/**
 * `@` mentions stay plain text in a message, so the agent reads the same thing the owner typed:
 * `@tower`, `@anthropic/claude-opus-5-5` or, with a thinking level, `@anthropic/claude-opus-5-5:high`,
 * the way Visor names a model, `@agent:7` for one of the conversation's subagents, `@tower:2` for a
 * chat it started on an instance, `@workflow:research-only` for one of the owner's workflows, and
 * `@src/app.ts` for a file attached from the project.
 */
export type MentionInstance = Pick<LinkMember, 'name' | 'url' | 'color' | 'icon' | 'shortName'>;

export const MentionAgentDefinitionSchema = z.object({
  name: z.string().check(z.minLength(1), z.maxLength(200)),
  description: z.string().check(z.maxLength(6000)),
  source: z.enum(['global', 'project']),
  /** From the agent's frontmatter, as its subagents show them. */
  color: z.optional(z.enum(AGENT_COLORS)),
  icon: z.optional(z.string().check(z.maxLength(8))),
  /** Its frontmatter's model, as `provider/model` or `provider/model:level`. */
  model: z.optional(z.string().check(z.maxLength(300))),
});

export type MentionAgentDefinition = z.infer<typeof MentionAgentDefinitionSchema>;

export const MentionAgentDefinitionsSchema = z.array(MentionAgentDefinitionSchema);

/**
 * A chat this conversation started on a linked instance, mentioned as `@tower:2` for the second it
 * started on Tower, to carry on there.
 */
export type MentionConversation = {
  instance: MentionInstance;
  key: string;
  summary: string;
  /** Its place among the chats this conversation started on that instance, from 1. */
  number: number;
  /** Its model's name, or `provider/model` when this instance doesn't know it. */
  model?: string;
  status?: 'running' | 'done';
  archived?: true;
};

export type MentionSources = {
  instances: readonly MentionInstance[];
  /** The chats this conversation started on linked instances. */
  conversations?: readonly MentionConversation[];
  models: readonly ModelOption[];
  /** Models the pickers leave out: a mention naming one exactly still finds it, the menu doesn't. */
  hidden?: readonly ModelOption[];
  agents?: readonly StageAgentProgress[];
  definitions?: readonly MentionAgentDefinition[];
  /** The files attached to the message, by path; only those count as file mentions. */
  files?: readonly string[];
  /** The owner's workflows, by id and name. */
  workflows?: readonly WorkflowChoice[];
  /** The councils this conversation can start, by name. */
  councils?: readonly CouncilChoice[];
};

/** A council the `@` menu offers: one with a `problem` shows, but can't start. */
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

/** An instance as the owner mentions it: its name in lower case, with spaces as dashes. */
export const instanceHandle = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '');

export const mentionInstances = (view: LinkView): readonly MentionInstance[] =>
  view.linked ? view.members.filter((member) => member.url !== view.self) : [];

const isLevel = (value: string): value is ThinkingLevel =>
  THINKING_LEVELS.some((level) => level === value);

/** `provider/model` or `provider/model:level`, with or without its `@`. */
export const parseModelToken = (token: string) => {
  const text = token.replace(/^@/, '');
  const slash = text.indexOf('/');

  if (slash <= 0 || slash === text.length - 1) return undefined;

  const provider = text.slice(0, slash);
  const rest = text.slice(slash + 1);
  const colon = rest.lastIndexOf(':');
  const level = colon > 0 ? rest.slice(colon + 1) : '';

  return isLevel(level)
    ? { provider, modelId: rest.slice(0, colon), thinkingLevel: level }
    : { provider, modelId: rest };
};

export const modelToken = (model: Pick<ModelOption, 'provider' | 'id'>, level?: ThinkingLevel) =>
  `@${model.provider}/${model.id}${level ? `:${level}` : ''}`;

export const instanceToken = (instance: Pick<MentionInstance, 'name'>) =>
  `@${instanceHandle(instance.name)}`;

export const definitionToken = (definition: Pick<MentionAgentDefinition, 'name'>) =>
  `@${instanceHandle(definition.name)}`;

export const conversationToken = (conversation: Pick<MentionConversation, 'instance' | 'number'>) =>
  `${instanceToken(conversation.instance)}:${conversation.number}`;

const AGENT = 'agent:';

export const agentToken = (agent: Pick<StageAgentProgress, 'id'>) => `@${AGENT}${agent.id}`;

const WORKFLOW = 'workflow:';

export const workflowToken = (workflow: Pick<WorkflowChoice, 'id'>) => `@${WORKFLOW}${workflow.id}`;

const COUNCIL = 'council:';

export const councilToken = (council: Pick<CouncilChoice, 'name'>) => `@${COUNCIL}${council.name}`;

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

  // A council by its name; one that isn't a council stays plain text.
  if (token.startsWith(COUNCIL)) {
    const name = token.slice(COUNCIL.length).toLowerCase();
    const council = councils.find((item) => item.name.toLowerCase() === name);

    return council ? ({ kind: 'council', council } as const) : undefined;
  }

  // A workflow by its id; one that isn't a workflow stays plain text.
  if (token.startsWith(WORKFLOW)) {
    const workflow = workflows.find((item) => item.id === token.slice(WORKFLOW.length));

    return workflow ? ({ kind: 'workflow', workflow } as const) : undefined;
  }

  if (token.startsWith(AGENT)) {
    const agent = agents.find((item) => item.id === token.slice(AGENT.length));

    return agent ? ({ kind: 'agent', agent } as const) : undefined;
  }

  // An instance's handle never has a colon, so `tower:2` can only be one of its chats.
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

  const parsed = parseModelToken(token);

  const model =
    parsed &&
    [...models, ...hidden].find(
      (item) => item.provider === parsed.provider && item.id === parsed.modelId,
    );

  if (!model || (parsed.thinkingLevel && !model.thinkingLevels.includes(parsed.thinkingLevel)))
    return undefined;

  return parsed.thinkingLevel
    ? ({ kind: 'model', model, thinkingLevel: parsed.thinkingLevel } as const)
    : ({ kind: 'model', model } as const);
};

/** What a token after `@` mentions, and how much of the token that takes. */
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

/** A token after `@`, at the start or after a space or an opening bracket, never inside a word. */
export const MENTION_START = /(?<![^\s([{])@/u;

export const mentionStartsAt = (text: string, at: number) =>
  MENTION_START.exec(text.slice(Math.max(0, at - 1), at + 1))?.index === (at > 0 ? 1 : 0);

export const MENTION_TOKEN = new RegExp(
  `${MENTION_START.source}([\\p{L}\\p{N}][\\p{L}\\p{N}._~+/:[\\]-]*)`,
  'gu',
);

// Code keeps its `@`s as they are; blanking it keeps every other offset where it was.
const CODE = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;

export type FoundMention = { from: number; to: number; mention: Mention };

const AFTER = /[\s.,;:!?)\]}]/u;

/** The attached file a path after `@` at `at` names, when the path ends where a word would. */
export const fileAt = (text: string, at: number, files: readonly string[]) =>
  [...files]
    .sort((first, second) => second.length - first.length)
    .find(
      (path) =>
        text.startsWith(path, at) &&
        (at + path.length === text.length || AFTER.test(text[at + path.length] ?? '')),
    );

// Paths can hold what other tokens can't, like brackets, so attached files are looked for first.
const fileMentions = (text: string, files: readonly string[]) => {
  const found: FoundMention[] = [];

  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    const path = mentionStartsAt(text, at) && fileAt(text, at + 1, files);

    if (path) found.push({ from: at, to: at + path.length + 1, mention: { kind: 'file', path } });
  }

  return found;
};

/** Every mention in some Markdown, outside code, by where it is. */
export const findMentions = (text: string, sources: MentionSources): FoundMention[] => {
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

/** A model a message mentions in passing, for the agent to use, as for subagents. */
const MentionedModelSchema = z.extend(ModelChoiceSchema, { name: NameSchema });

/** A subagent a message mentions in passing, for the agent to know which it means. */
const MentionedAgentSchema = z.object({
  id: z.string().check(z.maxLength(100)),
  role: StageAgentProgressSchema.shape.role,
  status: StageAgentProgressSchema.shape.status,
  name: NameSchema,
});

/** The models and subagents a message names in passing, sent beside its text. */
export const MessageMentionsSchema = z.object({
  models: z.array(MentionedModelSchema).check(z.maxLength(10)),
  agents: z.array(MentionedAgentSchema).check(z.maxLength(10)),
});

export type MessageMentions = z.infer<typeof MessageMentionsSchema>;

export type MentionedModel = z.infer<typeof MentionedModelSchema>;

export type MentionedAgent = z.infer<typeof MentionedAgentSchema>;

/** A subagent named right beside a model, by its definition's name, or a new one without. */
export type AgentModel = { agent?: string; model: string };

/** What a message's mentions ask for as it's sent. */
export type MessageIntent = {
  /** A model the message leads with switches the conversation, as the model picker does. */
  switchTo?: AgentSettings;
  definitions?: MentionAgentDefinition[];
  /** A new subagent it leads with, on the model it names just before that, if it does. */
  delegate?: { agent?: string; assignment: string; model?: string };
  /** The subagents it names beside a model elsewhere, which run on that model if delegated to. */
  pairs?: AgentModel[];
  /** The instances it mentions take it, on the model it mentions, or each one's own default. */
  handOff?: HandOffInput;
  /** A subagent it leads with gets it instead of the conversation's agent. */
  steer?: StageAgentProgress;
  /** The other models and subagents it mentions, which the agent reads about beside the text. */
  models: MentionedModel[];
  agents: MentionedAgent[];
  /** The workflow it names, the first if it names several, for the work to follow. */
  workflow?: WorkflowChoice;
  /** The council it names, the first if it names several, and what it asks without the mention. */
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

// Each instance takes the message, and each chat on one carries on with it, on the one model it
// mentions, if it mentions just one.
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

  if (mention.kind === 'conversation')
    return `${mention.conversation.instance.name}'s chat "${mention.conversation.summary}"`;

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

/**
 * What the instances a message mentions get: its words without the instances it leads with, which
 * took it, and every other mention as plain words. Models can lead beside those instances.
 */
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
  modelToken(mention.model, mention.thinkingLevel).slice(1);

/**
 * Each new subagent mentioned right beside a model, with only spaces between, and the model that
 * runs it: the one after it, as the `@` menu writes them, or else the one before. A model goes
 * with one subagent at most.
 */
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

// The one model the message names that no subagent beside it took, when it names just one.
const looseModel = (mentions: readonly FoundMention[], pairs: Pairs) => {
  const taken = new Set<FoundMention>(pairs.values());

  const paths = new Set(
    mentions.flatMap((found) => (isModel(found) && !taken.has(found) ? [pathOf(found)] : [])),
  );

  return paths.size === 1 ? [...paths][0] : undefined;
};

/**
 * The new subagent a message leads with and what it's asked, on the model beside it, as
 * `@Reviewer @anthropic/claude-opus-5-5:high check it` or `@anthropic/claude-opus-5-5:high
 * @Reviewer check it`.
 */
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

/** The subagents named beside a model past the message's lead, for the agent to run each on it. */
const namedPairs = (pairs: Pairs, lead?: FoundMention): AgentModel[] =>
  [...pairs]
    .filter(([agent, model]) => agent !== lead && model !== lead)
    .map(([{ mention }, model]) => ({
      ...(mention.kind === 'definition' ? { agent: mention.definition.name } : {}),
      model: pathOf(model),
    }));

// The council a message names, and what it asks of it: the message without the mention.
const councilOf = (text: string, mentions: readonly FoundMention[]) => {
  const found = mentions.find(({ mention }) => mention.kind === 'council');

  if (found?.mention.kind !== 'council') return undefined;

  const request = `${text.slice(0, found.from).trimEnd()} ${text.slice(found.to).trimStart()}`;

  return { name: found.mention.council.name, request: request.trim() };
};

/**
 * What a message's mentions ask for. Mentioning an instance hands the message there, and a chat
 * started on one carries on there, with the one model it mentions, unless nothing is left to hand off once the mentions are words. Otherwise a
 * model or subagent the message starts with is where it goes, and one anywhere else is only named
 * for the agent.
 */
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
  // A model that leads a new subagent is that subagent's, not the conversation's.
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
