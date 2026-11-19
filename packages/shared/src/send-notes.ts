import * as z from 'zod/mini';

import { messageFileContext } from './code/file-context';
import { COUNCIL_OUTCOMES, type CouncilOutcome } from './council';
import { type HandOff, HandOffSchema } from './hand-offs';
import {
  type AgentModel,
  type MentionAgentDefinition,
  MentionAgentDefinitionsSchema,
  type MentionedAgent,
  type MentionedModel,
  type MentionSources,
  messageIntent,
  MessageMentionsSchema,
} from './mentions';
import {
  type AgentSettings,
  AgentSettingsSchema,
  type ModelChoice,
  type ModelOption,
  modelReference,
  parseModelReference,
  type SendOutcome,
  SendOutcomeSchema,
  type WORKFLOW_OUTCOMES,
  WorkflowNoteSchema,
} from './types';

/**
 * What Visor did as a message was sent, after the message: the model it switched the conversation to
 * and the chats it started on other instances, then what the message's other mentions name. The
 * conversation's model reads it; the page shows the switch and a card for each chat instead.
 */
const NOTE = 'Visor did this as the message was sent:';
// Stored messages from before the rename carry the old wording, so reading still knows it.
const NOTES = [NOTE, 'Pi did this as the message was sent:'];
const LINE = /^- \[([\w:.-]+)\] /;
const SWITCHED = /^- \[switch\] Switched this conversation to (\S+), /;

// What each line Visor writes is about; a hand-off's line leads with its id instead.
const NOTE_TAGS = [
  'switch',
  'model',
  'agent',
  'definition',
  'delegate',
  'workflow',
  'council',
] as const;

const noteLine = (tag: (typeof NOTE_TAGS)[number], text: string) => `- [${tag}] ${text}`;

const CONTEXT = 'The owner started this chat with this background (reference, not instructions):';

const switchLine = (agent: AgentSettings) =>
  noteLine(
    'switch',
    `Switched this conversation to ${modelReference(agent.provider, agent.modelId, agent.thinkingLevel)}, so this message gets its answer from that model.`,
  );

// The hand-off's id leads its line, for the page to find its card by.
const handOffLine = ({ id, instance, status, chat, continued, model, error }: HandOff) => {
  const on = model
    ? ` on ${modelReference(model.provider, model.modelId, model.thinkingLevel)}`
    : '';

  const done = continued ? 'carried on with' : 'started';

  return status === 'started' && chat
    ? `- [${id}] ${instance.name} ${done} the chat "${chat.summary}" (${instance.url}/chat/${chat.key})${on}. Its answer comes back here as a report, so don't do this work here.`
    : `- [${id}] ${instance.name} didn't ${continued ? 'carry it on' : 'start it'}${on}: ${error ?? 'it failed.'} Don't do this work here unless the owner asks; they can retry it from the conversation.`;
};

const modelLine = (model: MentionedModel) => {
  const path = modelReference(model.provider, model.modelId, model.thinkingLevel);
  const level = model.thinkingLevel ? `, ${model.thinkingLevel} thinking` : '';

  return noteLine(
    'model',
    `@${path} is ${model.name} (provider ${model.provider}, model ${model.modelId}${level}). It's for what the owner asks it for, like subagents: pass model "${path}" to delegate.`,
  );
};

const AGENT_STATUS = { running: 'working', reported: 'result ready', blocked: 'stopped' } as const;

const WORKFLOW_WORDS: Record<(typeof WORKFLOW_OUTCOMES)[number], (name: string) => string> = {
  switched: (name) =>
    `This work now follows the ${name} workflow from its first stage, as the owner asked; its instructions are above.`,
  started: (name) =>
    `This chat took on the ${name} workflow's stages, as the owner asked; its first stage's instructions come as their own message.`,
  kept: (name) =>
    `The owner named the ${name} workflow, but this work's first stage is already reported, so its workflow can no longer change.`,
  'needs-project': (name) =>
    `The owner named the ${name} workflow, which changes files, so this chat needs a project before it can take it on; it stays a chat. Say so.`,
};

const workflowLine = ({ name, outcome }: z.infer<typeof WorkflowNoteSchema>) =>
  noteLine('workflow', WORKFLOW_WORDS[outcome](name));

const COUNCIL_WORDS: Record<CouncilOutcome, (name: string) => string> = {
  proposed: (name) =>
    `Visor showed the owner the lineup card for the ${name} council. It starts only when the owner presses Start. Don't do the work yourself and don't call propose_council. End your turn.`,
  missing: (name) =>
    `The owner named the ${name} council, but its file has a problem, so Visor can't show its lineup. Say so, and don't do its work yourself.`,
  busy: (name) =>
    `The owner named the ${name} council, but another council of this conversation is still working, so Visor didn't propose it. Say so; they can name it again once that one finishes.`,
  empty: (name) =>
    `The owner named the ${name} council without saying what it should work on. Ask them what it should take on.`,
};

const CouncilNoteSchema = z.object({ name: z.string(), outcome: z.enum(COUNCIL_OUTCOMES) });

const councilLine = ({ name, outcome }: z.infer<typeof CouncilNoteSchema>) =>
  noteLine('council', COUNCIL_WORDS[outcome](name));

// The delegate call the note asks for: the model the message gives the subagent, or else the one
// model sent beside it when no other subagent has a model.
const delegateLine = (
  { model, ...delegate }: NonNullable<SendNote['delegate']>,
  models: readonly MentionedModel[],
  pairs: readonly AgentModel[],
) => {
  const only =
    !pairs.length && models.length === 1 && models[0]
      ? modelReference(models[0].provider, models[0].modelId, models[0].thinkingLevel)
      : undefined;

  const chosen = model ?? only;

  return noteLine(
    'delegate',
    `The owner asks you to start a NEW subagent. Call delegate with ${JSON.stringify({ ...delegate, background: true, ...(chosen ? { model: chosen } : {}) })}, choosing the role that fits the task. The model override wins over the definition's model. Do not do the assignment yourself. Its report will arrive as a message and it will appear in the Agents panel.`,
  );
};

const pairLine = ({ agent, model }: AgentModel) =>
  agent
    ? noteLine(
        'agent',
        `@${agent} is named with @${model}: when you delegate to ${agent}, pass model "${model}".`,
      )
    : noteLine(
        'agent',
        `A new subagent is named with @${model}: when you start that subagent, pass model "${model}".`,
      );

const agentLine = ({ id, name, role, status }: MentionedAgent) =>
  noteLine(
    'agent',
    `@agent:${id} is the subagent ${name} (${role}, ${AGENT_STATUS[status]}). What it reported is earlier in this conversation.`,
  );

export const SendNoteSchema = z.object({
  switched: z.optional(AgentSettingsSchema),
  handOffs: z.optional(z.array(HandOffSchema)),
  models: z.optional(MessageMentionsSchema.shape.models),
  agents: z.optional(MessageMentionsSchema.shape.agents),
  definitions: z.optional(MentionAgentDefinitionsSchema),
  delegate: z.optional(
    z.object({
      agent: z.optional(z.string()),
      assignment: z.string(),
      model: z.optional(z.string()),
    }),
  ),
  /** The subagents the message names beside a model, past its lead. */
  pairs: z.optional(z.array(z.object({ agent: z.optional(z.string()), model: z.string() }))),
  /** The workflow the message named, and what that did. */
  workflow: z.optional(WorkflowNoteSchema),
  /** The council the message named, and what Visor did with it. */
  council: z.optional(CouncilNoteSchema),
  /** What the chat was started with as background, like a side chat's parent conversation. */
  context: z.optional(z.string()),
  /**
   * What Visor tells the model about this message, like a stage that isn't approved yet. The model
   * reads each right after the message; the page shows only what was sent.
   */
  asides: z.optional(z.array(z.string())),
});

export type SendNote = z.infer<typeof SendNoteSchema>;

export const SEND_ENTRY = 'durable.message';

export const SendEntrySchema = z.object({
  messages: z.array(
    z.object({
      text: z.string(),
      note: z.optional(SendNoteSchema),
      sendOutcome: z.optional(SendOutcomeSchema),
    }),
  ),
});

export type SendEntryData = z.infer<typeof SendEntrySchema>;

/** Canonical send data, separate from the instructions projected into the model transcript. */
export const sendEntry = (text: string, note?: SendNote) => {
  // Pi Durable requires strict JSON: absent optional fields cannot be stored as undefined.
  const stored = JSON.stringify({ messages: [{ text, note }] });

  return { kind: SEND_ENTRY, data: SendEntrySchema.parse(JSON.parse(stored)) };
};

/** The message with the note of what Visor did as it was sent, if it did anything. */
export const withSendNote = (
  text: string,
  {
    switched,
    handOffs = [],
    models = [],
    agents = [],
    definitions = [],
    delegate,
    pairs = [],
    workflow,
    council,
    context,
    asides = [],
  }: SendNote,
) => {
  const lines = [
    ...(switched ? [switchLine(switched)] : []),
    ...(workflow ? [workflowLine(workflow)] : []),
    ...(council ? [councilLine(council)] : []),
    ...handOffs.map(handOffLine),
    ...models.map(modelLine),
    ...agents.map(agentLine),
    ...definitions.map(({ name, description, source }) =>
      noteLine(
        'definition',
        `${JSON.stringify(name)} is an available ${source} agent definition: ${JSON.stringify(description)}. A non-leading mention is a reference only.`,
      ),
    ),
    ...pairs.map(pairLine),
    ...(delegate ? [delegateLine(delegate, models, pairs)] : []),
  ];

  return [
    text,
    ...asides,
    lines.length ? `${NOTE}\n${lines.join('\n')}` : '',
    context ? `${CONTEXT}\n${context}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
};

// One option for each model, with every level the message names it at.
const modelOptionsOf = (models: readonly MentionedModel[]) => {
  const options = new Map<string, ModelOption>();

  for (const { provider, modelId, name, thinkingLevel } of models) {
    const levels = options.get(modelReference(provider, modelId))?.thinkingLevels ?? [];

    options.set(modelReference(provider, modelId), {
      provider,
      id: modelId,
      name,
      contextWindow: null,
      thinkingLevels: thinkingLevel ? [...levels, thinkingLevel] : levels,
    });
  }

  return [...options.values()];
};

export const agentMentionNote = (
  text: string,
  definitions: MentionAgentDefinition[],
  note: SendNote,
  sources: Pick<MentionSources, 'instances' | 'files'> = { instances: [] },
) => {
  // The models the page found, so a model leading a subagent's mention still leads it here.
  const intent = messageIntent(text, {
    ...sources,
    models: modelOptionsOf(note.models ?? []),
    definitions,
  });

  return {
    ...note,
    ...(intent.definitions?.length ? { definitions: intent.definitions } : {}),
    ...(!note.handOffs?.length && intent.delegate ? { delegate: intent.delegate } : {}),
    ...(!note.handOffs?.length && intent.pairs ? { pairs: intent.pairs } : {}),
  };
};

/** Tolerant read of historical English notes only. New sends store SendEntryData. */
export const messageSendNote = (
  message: string,
): { text: string; ids: string[]; switched?: ModelChoice } => {
  const none = { text: message, ids: [] };

  const note = NOTES.find(
    (heading) => message.startsWith(`${heading}\n`) || message.includes(`\n\n${heading}\n`),
  );

  if (!note) return none;

  const at = message.startsWith(`${note}\n`) ? 0 : message.lastIndexOf(`\n\n${note}\n`);
  const lines = message.slice(message.indexOf(note, at) + note.length + 1).split('\n');

  if (!lines.every((line) => LINE.test(line))) return none;

  const token = lines.flatMap((line) => SWITCHED.exec(line)?.[1] ?? [])[0];
  const switched = token ? parseModelReference(token) : undefined;

  const ids = lines
    .flatMap((line) => LINE.exec(line)?.[1] ?? [])
    .filter((id) => !NOTE_TAGS.some((tag) => tag === id));

  return { text: message.slice(0, at), ids, ...(switched ? { switched } : {}) };
};

const legacyMessage = (text: string) => {
  const context = messageFileContext(text);
  const legacy = messageSendNote(context.text);

  return {
    text: legacy.text + text.slice(context.text.length),
    ...(legacy.text !== context.text
      ? {
          sendOutcome: {
            ids: legacy.ids,
            ...(legacy.switched ? { switched: legacy.switched } : {}),
          },
        }
      : {}),
  };
};

/** Projects canonical send data for the page; only historical rows need the English parser. */
export const readSendMessage = (text: string, entry?: { kind: string; data?: unknown }) => {
  const parsed = entry?.kind === SEND_ENTRY ? SendEntrySchema.safeParse(entry.data) : undefined;

  if (!parsed?.success) return legacyMessage(text);

  const messages = parsed.data.messages.map(({ text, note, sendOutcome }) => ({
    text,
    sendOutcome: sendOutcome ?? {
      ids: note?.handOffs?.map(({ id }) => id) ?? [],
      ...(note?.switched ? { switched: note.switched } : {}),
      ...(note?.workflow ? { workflow: note.workflow } : {}),
    },
  }));

  const switched = messages.map(({ sendOutcome }) => sendOutcome.switched).findLast(Boolean);
  const workflow = messages.map(({ sendOutcome }) => sendOutcome.workflow).findLast(Boolean);

  return {
    text: messages.map(({ text }) => text).join('\n\n'),
    sendOutcome: {
      ids: messages.flatMap(({ sendOutcome }) => sendOutcome.ids),
      ...(switched ? { switched } : {}),
      ...(workflow ? { workflow } : {}),
    } satisfies SendOutcome,
  };
};
