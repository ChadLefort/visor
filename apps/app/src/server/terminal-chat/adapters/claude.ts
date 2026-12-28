import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { LooseFlagSchema, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { attachClaudeArtifacts, linkedInReplies } from '~/server/claude-artifacts/extract';

import {
  cleanUserText,
  extractImageBlocks,
  extractTextBlocks,
  looseRecord,
  normalizeCwd,
  parseJsonLines,
  readHeadLines,
  sanitizeSessionId,
  toolResultMessage,
  trimTitle,
} from '../normalize';
import { assertSafeTranscriptFile, readBoundedTail } from '../safe-fs';
import {
  recordClaudeBash,
  recordClaudeLocalCommand,
  recordClaudeModel,
  recordClaudeSettings,
} from './claude-commands';
import {
  claudeProcess,
  claudeRoot,
  claudeSessionDirectory,
  claudeSettingsPath,
  encodeClaudeDirectory,
} from './claude-files';
import { claudeQueue, INTERRUPTED } from './claude-queue';
import {
  claudeEffortConfirmShown,
  claudeScreenApproval,
  claudeScreenDraft,
  claudeScreenQuestion,
  claudeScreenReplies,
} from './claude-screen';
import {
  ClaudeRecordFields,
  messageBlocks,
  MID_TURN_START,
  withUnwrittenTurn,
} from './claude-unwritten';
import { listClaudeWorkflows } from './claude-workflows';
import {
  applyLiveSettings,
  createParseState,
  discoverProjectJsonls,
  finishParsedTranscript,
  jsonLinesTranscript,
  jsonSettings,
  metaByModification,
  parseAssistantBlocks,
  readLiveSettings,
  recordThinkingLevel,
  TokenCountSchema,
} from './shared';
import type { TranscriptParseState } from './shared';
import type {
  FileTranscriptAdapter,
  ParsedTranscript,
  SubagentListing,
  TranscriptCandidate,
  TranscriptEnrichContext,
  TranscriptSubagent,
} from './types';

const OriginSchema = looseRecord({
  kind: LooseTextSchema,
  name: LooseTextSchema,
  body: LooseTextSchema,
});

const ClaudeEntrySchema = z.object({
  type: LooseTextSchema,
  subtype: LooseTextSchema,
  level: LooseTextSchema,
  uuid: LooseTextSchema,
  agentId: z.optional(z.unknown()),
  cwd: LooseTextSchema,
  summary: LooseTextSchema,
  timestamp: z.optional(z.unknown()),
  isSidechain: LooseFlagSchema,
  isMeta: LooseFlagSchema,
  isCompactSummary: LooseFlagSchema,
  isApiErrorMessage: LooseFlagSchema,
  effort: LooseTextSchema,
  thinkingDisplay: LooseTextSchema,
  content: LooseTextSchema,
  error: z.optional(z.unknown()),
  ...ClaudeRecordFields,
  origin: OriginSchema,
  compactMetadata: looseRecord({ postTokens: TokenCountSchema }),
  attachment: looseRecord({
    type: LooseTextSchema,
    source_uuid: LooseTextSchema,
    prompt: z.optional(z.unknown()),
    origin: OriginSchema,
  }),
  message: looseRecord({
    role: LooseTextSchema,
    content: z.optional(z.unknown()),
    model: LooseTextSchema,
    usage: looseRecord({
      input_tokens: TokenCountSchema,
      cache_read_input_tokens: TokenCountSchema,
      cache_creation_input_tokens: TokenCountSchema,
    }),
  }),
});

type ClaudeEntry = z.output<typeof ClaudeEntrySchema>;

const ClaudeErrorSchema = looseRecord({
  message: LooseTextSchema,
  error: looseRecord({ message: LooseTextSchema }),
});

const ToolResultBlockSchema = z.object({
  type: z.literal('tool_result'),
  tool_use_id: LooseTextSchema,
  content: z.optional(z.unknown()),
  is_error: LooseFlagSchema,
});

const AgentMetaSchema = looseRecord({
  agentType: LooseTextSchema,
  description: LooseTextSchema,
  finished: LooseFlagSchema,
});

const TASK_SUMMARY_TAG = /<summary>([\s\S]*?)<\/summary>/;

const decodeXml = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');

const extractClaudeErrorText = (entry: ClaudeEntry, messageContent: unknown): string => {
  const fromBlocks = extractTextBlocks(messageContent);

  if (fromBlocks) return fromBlocks;

  const content = entry.content.trim();

  if (content) return content;

  const error = ClaudeErrorSchema.parse(entry.error);
  const nested = error.message.trim() || error.error.message.trim();

  if (nested) return nested;

  return typeof entry.error === 'string' ? entry.error.trim() : '';
};

// Claude Code keeps what it adds for the model, like a pasted image's file path, a skill's
// instructions or a compaction's summary, as user entries its own screen never shows.
const hiddenFromOwner = (entry: ClaudeEntry) => entry.isMeta || entry.isCompactSummary;

const candidateMeta = async (filePath: string) => {
  const head = await readHeadLines(filePath, ClaudeEntrySchema);
  let cwd: string | undefined;
  let title: string | undefined;

  for (const entry of head) {
    if (!cwd && entry.cwd) cwd = normalizeCwd(entry.cwd);

    if (!title && entry.type === 'summary') title = trimTitle(entry.summary);

    if (!title && entry.type === 'user' && !entry.isSidechain && !hiddenFromOwner(entry)) {
      title = trimTitle(cleanUserText(extractTextBlocks(entry.message.content)));
    }
  }

  return { cwd, title };
};

const claudeMeta = metaByModification(candidateMeta);

const discoverClaude = (cwd: string | undefined, env: NodeJS.ProcessEnv) =>
  discoverProjectJsonls({
    root: claudeRoot(env),
    cwd,
    encodeDirectory: encodeClaudeDirectory,
    readMeta: claudeMeta,
  });

const recordClaudeToolResults = (content: unknown[], id: string, state: TranscriptParseState) => {
  content.forEach((raw, index) => {
    const block = ToolResultBlockSchema.safeParse(raw).data;

    if (!block) return;

    const callId = block.tool_use_id;
    const open = callId ? state.openTools.get(callId) : undefined;

    if (callId) state.openTools.delete(callId);

    state.messages.push(
      toolResultMessage(
        `${id}:res:${index}`,
        callId || `${id}:${index}`,
        open?.name ?? 'tool',
        extractTextBlocks(block.content),
        block.is_error,
      ),
    );
  });
};

const MID_TURN_END = '\n\nThis is how Claude Code surfaces messages';

// oxlint-disable-next-line visor/comments
// A running subagent gets what the owner sends it as a meta entry that wraps the message.
const unwrapMidTurn = (entry: ClaudeEntry): ClaudeEntry => {
  const { content } = entry.message;

  if (
    !entry.isMeta ||
    entry.origin.kind !== 'human' ||
    typeof content !== 'string' ||
    !content.startsWith(MID_TURN_START)
  ) {
    return entry;
  }

  const body = content.slice(MID_TURN_START.length);
  const end = body.lastIndexOf(MID_TURN_END);

  return {
    ...entry,
    isMeta: false,
    message: { ...entry.message, content: end === -1 ? body : body.slice(0, end) },
  };
};

// oxlint-disable-next-line visor/comments -- Claude Code's own wrapper
// Claude Code warns the model with this about what another agent relays.
const RELAYED_WARNING = /^<artifact-content-authored-by-others\/>\n.*\n/;

const recordPeerMessage = ({ origin }: ClaudeEntry, id: string, state: TranscriptParseState) => {
  const text = origin.body.replace(RELAYED_WARNING, '').trim();

  if (!text) return;

  state.messages.push({
    id,
    role: 'user',
    source: 'agent',
    agent: origin.name || 'Another agent',
    text,
  });
};

const handleClaudeUser = (entry: ClaudeEntry, id: string, state: TranscriptParseState) => {
  const { content } = entry.message;

  const rawText =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? extractTextBlocks(content)
        : '';

  recordClaudeSettings(rawText, entry.timestamp, state);

  // Claude Code tells the model a background task ended in a user entry of its own, as XML whose
  // summary reads like `Agent "Fix the build" finished`.
  if (entry.origin.kind === 'task-notification') {
    const summary = TASK_SUMMARY_TAG.exec(rawText)?.[1]?.trim();

    if (summary) {
      state.messages.push({ id: `${id}:task`, role: 'system', text: decodeXml(summary) });
    }

    return;
  }

  if (entry.origin.kind === 'peer') {
    recordPeerMessage(entry, id, state);

    return;
  }

  if (hiddenFromOwner(entry)) return;

  if (rawText.startsWith(INTERRUPTED)) {
    state.messages.push({ id: `${id}:interrupted`, role: 'system', text: 'Interrupted' });

    return;
  }

  if (recordClaudeBash(rawText, id, entry.timestamp, state)) return;

  if (typeof content === 'string') {
    const value = cleanUserText(content);

    if (value) {
      state.messages.push({ id, role: 'user', text: value });
    }

    return;
  }

  if (!Array.isArray(content)) return;

  const userText = cleanUserText(rawText);
  const images = extractImageBlocks(content);

  if (userText || images.length > 0) {
    state.messages.push({
      id: `${id}:text`,
      role: 'user',
      text: userText,
      ...(images.length > 0 ? { images } : {}),
    });
  }

  recordClaudeToolResults(content, id, state);
};

// oxlint-disable-next-line visor/comments
// Claude Code records what reaches it mid-turn as a `queued_command` attachment, not a user entry.
const handleClaudeAttachment = (entry: ClaudeEntry, id: string, state: TranscriptParseState) => {
  const { attachment } = entry;

  if (attachment.type !== 'queued_command') return;

  handleClaudeUser(
    {
      ...entry,
      origin: attachment.origin,
      message: { ...entry.message, content: messageBlocks(attachment.prompt) },
    },
    id,
    state,
  );
};

const SummaryBlockSchema = z.object({ type: z.literal('thinking'), thinking: z.string() });

// oxlint-disable-next-line visor/comments
// With `updates` thinking display, the API leaves real thinking empty and fills thinking blocks with
// its summaries of the prose between tool calls, which Claude Code's terminal draws as replies.
const summariesAsReplies = (content: unknown) =>
  Array.isArray(content)
    ? content.map((block: unknown) => {
        const summary = SummaryBlockSchema.safeParse(block).data;

        return summary ? { type: 'text', text: summary.thinking } : block;
      })
    : content;

const handleClaudeAssistant = (entry: ClaudeEntry, id: string, state: TranscriptParseState) => {
  const msg = entry.message;

  const isError =
    entry.isApiErrorMessage || (typeof entry.error === 'string' && entry.error.trim().length > 0);

  if (isError) {
    recordClaudeModel(msg.model, entry.timestamp, state);

    const message = extractClaudeErrorText(entry, msg.content) || 'API request failed.';

    state.messages.push({ id: `${id}:error`, role: 'system', text: message, error: true });

    return;
  }

  const { usage } = msg;

  const tokens =
    usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens;

  if (tokens > 0) state.contextTokens = tokens;

  const content =
    entry.thinkingDisplay === 'updates' ? summariesAsReplies(msg.content) : msg.content;

  parseAssistantBlocks(content, id, state, 'tool_use', 'input');
  recordClaudeModel(msg.model, entry.timestamp, state);

  if (entry.effort) recordThinkingLevel(state, entry.effort, entry.timestamp);
};

const handleClaudeSystem = (entry: ClaudeEntry, id: string, state: TranscriptParseState) => {
  if (entry.subtype === 'compact_boundary') {
    const { postTokens } = entry.compactMetadata;

    if (postTokens > 0) state.contextTokens = postTokens;

    state.messages.push({ id: `${id}:compacted`, role: 'system', text: 'Conversation compacted' });

    return;
  }

  if (entry.subtype === 'local_command') {
    recordClaudeLocalCommand(entry.content, id, entry.timestamp, state);

    return;
  }

  if (entry.subtype === 'informational' && entry.content) {
    state.messages.push({ id: `${id}:note`, role: 'system', text: entry.content });

    return;
  }

  if (entry.subtype !== 'api_error' && entry.level !== 'error') return;

  const message = extractClaudeErrorText(entry, undefined);

  if (!message) return;

  state.messages.push({ id: `${id}:error`, role: 'system', text: message, error: true });
};

const parseClaudeTranscript = (
  all: readonly ClaudeEntry[],
  limit: number,
  agentId: string | undefined,
): ParsedTranscript => {
  const state = createParseState();

  // A session's own transcript can hold its subagents' entries too, as sidechains.
  const entries = all.filter((entry) =>
    agentId === undefined ? !entry.isSidechain : entry.agentId === agentId,
  );

  withUnwrittenTurn(entries).forEach((entry, index) => {
    const id = entry.uuid || `claude-${index}`;

    if (entry.type === 'user') handleClaudeUser(unwrapMidTurn(entry), id, state);
    else if (entry.type === 'attachment') handleClaudeAttachment(entry, id, state);
    else if (entry.type === 'assistant') handleClaudeAssistant(entry, id, state);
    else if (entry.type === 'system') handleClaudeSystem(entry, id, state);
  });

  const queue = claudeQueue(entries);
  const landed = state.messages.filter(({ role, source }) => role === 'user' && source !== 'agent');

  // oxlint-disable-next-line visor/comments
  // Tool output also names artifacts the agent only read, like the Design type the artifacts guide
  // links to, which the owner can't open. Claude Code links what it made in its reply.
  const resolved = attachClaudeArtifacts(state.messages, [], linkedInReplies(state.messages));

  state.messages = resolved.messages;

  return {
    ...finishParsedTranscript(state, limit),
    queue: {
      waiting: queue.waiting,
      received: [
        ...queue.received,
        ...landed.map(({ id, text, images }) => ({ id, text, images: images?.length ?? 0 })),
      ],
    },
    ...(resolved.artifacts.length > 0 ? { artifacts: resolved.artifacts } : {}),
  };
};

const ModelSettingsSchema = z.looseObject({
  modelSettings: z.catch(
    z.optional(z.record(z.string(), z.looseObject({ effortLevel: z.optional(z.unknown()) }))),
    undefined,
  ),
});

// oxlint-disable-next-line visor/comments
// `/effort` saves its level per model under `modelSettings`, where sessions on that model start, and
// older versions kept one top-level `effortLevel`. A level set mid-turn reaches only this file.
const claudeEffortSettings = (model: string | undefined) => (raw: string) => {
  const fields = jsonSettings('effortLevel')(raw);
  const key = model?.replace(/\[1m\]$/i, '').replace(/-\d{8}$/, '');
  const byModel = ModelSettingsSchema.safeParse(JSON.parse(raw)).data?.modelSettings;

  if (!byModel) return fields;

  const saved = key && Object.hasOwn(byModel, key) ? byModel[key]?.effortLevel : undefined;

  return { ...fields, thinkingLevel: saved };
};

// oxlint-disable-next-line visor/comments -- what Claude Code leaves out of its log
// A Claude Code that quits or is killed takes its queue with it, which its log never says.
const withoutLostQueue = (parsed: ParsedTranscript, startedAt: number): ParsedTranscript =>
  parsed.queue
    ? {
        ...parsed,
        queue: {
          ...parsed.queue,
          waiting: parsed.queue.waiting.filter(({ at }) => at >= startedAt),
        },
      }
    : parsed;

const enrichClaude = async (
  parsed: ParsedTranscript,
  { env, pid }: TranscriptEnrichContext,
): Promise<ParsedTranscript> => {
  const [settings, running] = await Promise.all([
    readLiveSettings(claudeSettingsPath(env), claudeEffortSettings(parsed.model)),
    pid ? claudeProcess(pid, env) : undefined,
  ]);

  return applyLiveSettings(withoutLostQueue(parsed, running?.startedAt ?? 0), settings);
};

const readAgentMeta = metaByModification(async (metaPath: string) => {
  const meta = AgentMetaSchema.parse(JSON.parse(await readFile(metaPath, 'utf8')));

  return {
    type: meta.agentType.trim(),
    description: trimTitle(meta.description),
    finished: meta.finished,
  };
});

// Claude Code marks a subagent finished when it ends on its own, but not one the owner stops, whose
// transcript ends on the interruption instead.
const endedByInterruption = metaByModification(async (filePath: string) => {
  const last = parseJsonLines((await readBoundedTail(filePath, 4096)).text, ClaudeEntrySchema).at(
    -1,
  );

  const content = last?.message.content;

  return (typeof content === 'string' ? content : extractTextBlocks(content)).startsWith(
    INTERRUPTED,
  );
});

// oxlint-disable-next-line visor/comments -- where Claude Code keeps subagents
// Claude Code keeps each subagent as `agent-<id>.jsonl`, with what it was asked in `agent-<id>.meta.json`.
const readSubagent = async (
  root: string,
  directory: string,
  metaName: string,
  processStartedAt: number,
): Promise<TranscriptSubagent | undefined> => {
  const id = sanitizeSessionId(metaName.slice('agent-'.length, -'.meta.json'.length));

  if (!id) return undefined;

  const [transcript, metaFile] = await Promise.all([
    assertSafeTranscriptFile(root, join(directory, `agent-${id}.jsonl`)),
    assertSafeTranscriptFile(root, join(directory, metaName)),
  ]);

  const meta = await readAgentMeta(metaFile.path, metaFile.mtimeMs);

  const done = meta.finished || (await endedByInterruption(transcript.path, transcript.mtimeMs));
  const cutOff = transcript.mtimeMs < processStartedAt;

  return {
    id,
    filePath: transcript.path,
    name: meta.type || 'Subagent',
    ...(meta.description ? { description: meta.description } : {}),
    state: done ? 'done' : cutOff ? 'stopped' : 'running',
    ...(transcript.birthtimeMs > 0 ? { createdAt: transcript.birthtimeMs } : {}),
    updatedAt: transcript.mtimeMs,
  };
};

const listClaudeSubagents = async (
  session: TranscriptCandidate,
  env: NodeJS.ProcessEnv,
  pid?: number,
): Promise<SubagentListing> => {
  const directory = join(claudeSessionDirectory(session), 'subagents');
  const startedAt = (pid ? await claudeProcess(pid, env) : undefined)?.startedAt ?? 0;

  const [names, { workflows, watchPaths }] = await Promise.all([
    readdir(directory).catch((): string[] => []),
    listClaudeWorkflows(session, startedAt),
  ]);

  const agents = await Promise.all(
    names
      .filter((name) => name.startsWith('agent-') && name.endsWith('.meta.json'))
      .map((name) =>
        readSubagent(claudeRoot(env), directory, name, startedAt).catch(() => undefined),
      ),
  );

  return {
    agents: agents.filter((agent): agent is TranscriptSubagent => agent !== undefined),
    workflows,
    watchPaths: [directory, ...watchPaths],
  };
};

export const claudeAdapter: FileTranscriptAdapter = {
  harness: 'claude',
  rootDir: claudeRoot,
  discover: discoverClaude,
  ...jsonLinesTranscript(ClaudeEntrySchema, parseClaudeTranscript),
  extraWatchPaths: (_sessionId, env) => [claudeSettingsPath(env)],
  enrich: enrichClaude,
  screenQuestion: claudeScreenQuestion,
  screenApproval: claudeScreenApproval,
  screenReplies: claudeScreenReplies,
  screenDraft: claudeScreenDraft,
  commandConfirmation: { command: /^\/effort\s+\S+$/, shown: claudeEffortConfirmShown },
  // oxlint-disable-next-line visor/comments
  // Ctrl+X Ctrl+S is chat:sendNow in any terminal; its Ctrl+Enter binding needs extended keys.
  sendNow: { keys: ['\u0018', '\u0013'], onePerPress: true },
  subagents: listClaudeSubagents,
  processSession: async (pid, env) => (await claudeProcess(pid, env))?.sessionId,
};
