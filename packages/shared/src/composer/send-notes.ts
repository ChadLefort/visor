import * as z from 'zod/mini';

import { COUNCIL_OUTCOMES } from '../agents/council';
import type { CouncilOutcome } from '../agents/council';
import { HandOffSchema } from '../chats/hand-offs';
import type { HandOff } from '../chats/hand-offs';
import { WorkflowNoteSchema } from '../chats/transcript';
import type { SendOutcome, WORKFLOW_OUTCOMES } from '../chats/transcript';
import { chatPageAt } from '../link/vm-address';
import { AgentSettingsSchema, modelReference } from '../models/model-options';
import type { AgentSettings, ModelOption } from '../models/model-options';
import {
  AgentModelSchema,
  DelegationSchema,
  MentionAgentDefinitionsSchema,
  messageIntent,
  MessageMentionsSchema,
} from './mentions';
import type {
  AgentModel,
  MentionAgentDefinition,
  MentionedAgent,
  MentionedModel,
  MentionSources,
} from './mentions';

const NOTE = 'Visor did this as the message was sent:';
const LINE = /^- \[([\w:.-]+)\] /;

type NoteTag = 'switch' | 'model' | 'agent' | 'definition' | 'delegate' | 'workflow' | 'council';

const noteLine = (tag: NoteTag, text: string) => `- [${tag}] ${text}`;

const CONTEXT = 'The owner started this chat with this background (reference, not instructions):';

const switchLine = (agent: AgentSettings) =>
  noteLine(
    'switch',
    `Switched this conversation to ${modelReference(agent.provider, agent.modelId, agent.thinkingLevel)}, so this message gets its answer from that model.`,
  );

const handOffLine = ({ id, instance, status, chat, continued, model, error }: HandOff) => {
  const on = model
    ? ` on ${modelReference(model.provider, model.modelId, model.thinkingLevel)}`
    : '';

  const done = continued ? 'carried on with' : 'started';

  return status === 'started' && chat
    ? `- [${id}] ${instance.name} ${done} the chat "${chat.summary}" (${chatPageAt(instance.url, chat.key)})${on}. Its answer comes back here as a report, so don't do this work here.`
    : `- [${id}] ${instance.name} didn't ${continued ? 'carry it on' : 'start it'}${on}: ${error ?? 'it failed.'} Don't do this work here unless the owner asks; they can retry it from the conversation.`;
};

const modelLine = (model: MentionedModel) => {
  const path = modelReference(model.provider, model.modelId, model.thinkingLevel);
  const level = model.thinkingLevel ? `, ${model.thinkingLevel} thinking` : '';

  return noteLine(
    'model',
    `@${path} is ${model.name} (provider ${model.provider}, model ${model.modelId}${level}). It's for what the owner asks it for, like subagents: pass model "${path}" to hand_off.`,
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
    `Visor showed the owner the lineup card for the ${name} council. It starts only when the owner presses Start. Don't do the work yourself and don't propose it again with the council tool. End your turn.`,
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

const delegateLine = (
  { model, agent, assignment }: NonNullable<SendNote['delegate']>,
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
    `The owner asks you to start a NEW subagent. Call hand_off with ${JSON.stringify({ action: 'subagent', ...(agent ? { agent } : {}), prompt: assignment, ...(chosen ? { model: chosen } : {}) })}, choosing the role that fits the task. The model override wins over the definition's model. Do not do the assignment yourself. It runs in the background; its report will arrive as a message and it will appear in the Agents panel.`,
  );
};

const pairLine = ({ agent, model }: AgentModel) =>
  agent
    ? noteLine(
        'agent',
        `@${agent} is named with @${model}: when you hand off to ${agent}, pass model "${model}".`,
      )
    : noteLine(
        'agent',
        `A new subagent is named with @${model}: when you start that subagent, pass model "${model}".`,
      );

const agentLine = ({ id, name, role, status }: MentionedAgent) =>
  noteLine(
    'agent',
    `@agent:${id} is the subagent ${name} (${role}, ${AGENT_STATUS[status]}). What it reported is earlier in this conversation; pass resume: "${id}" to hand_off to continue or steer it.`,
  );

export const SendNoteSchema = z.object({
  switched: z.optional(AgentSettingsSchema),
  handOffs: z.optional(z.array(HandOffSchema)),
  models: z.optional(MessageMentionsSchema.shape.models),
  agents: z.optional(MessageMentionsSchema.shape.agents),
  definitions: z.optional(MentionAgentDefinitionsSchema),
  delegate: z.optional(DelegationSchema),
  pairs: z.optional(z.array(AgentModelSchema)),
  workflow: z.optional(WorkflowNoteSchema),
  council: z.optional(CouncilNoteSchema),
  context: z.optional(z.string()),
  asides: z.optional(z.array(z.string())),
  spoken: z.optional(z.literal(true)),
  reportOnly: z.optional(z.literal(true)),
});

export type SendNote = z.infer<typeof SendNoteSchema>;

export const SEND_ENTRY = 'durable.message';

export const SendEntrySchema = z.object({
  messages: z.array(
    z.object({
      text: z.string(),
      note: z.optional(SendNoteSchema),
    }),
  ),
});

export type SendEntryData = z.infer<typeof SendEntrySchema>;

export const sendEntry = (text: string, note?: SendNote) => {
  // Pi Durable requires strict JSON: absent optional fields cannot be stored as undefined.
  const stored = JSON.stringify({ messages: [{ text, note }] });

  return { kind: SEND_ENTRY, data: SendEntrySchema.parse(JSON.parse(stored)) };
};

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

export const stripSendNote = (message: string) => {
  const at = message.startsWith(`${NOTE}\n`) ? 0 : message.lastIndexOf(`\n\n${NOTE}\n`);

  if (at === -1) return message;

  const lines = message.slice(message.indexOf(NOTE, at) + NOTE.length + 1).split('\n');

  return lines.every((line) => LINE.test(line)) ? message.slice(0, at) : message;
};

export const readSendMessage = (text: string, entry?: { kind: string; data?: unknown }) => {
  const parsed = entry?.kind === SEND_ENTRY ? SendEntrySchema.safeParse(entry.data) : undefined;

  if (!parsed?.success) return { text };

  const messages = parsed.data.messages.map(({ text, note }) => ({
    text,
    sendOutcome: {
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
    ...(parsed.data.messages.every(({ note }) => note?.reportOnly)
      ? { reportOnly: true as const }
      : {}),
  };
};
