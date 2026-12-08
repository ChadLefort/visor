import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';

import type { Context } from '@earendil-works/chord/context';
import type { Message, ModelThinkingLevel } from '@earendil-works/pi-ai';
import type { FileEntry, SessionEntry } from '@earendil-works/pi-coding-agent';
import type { AgentState, Conversation } from '@earendil-works/pi-durable';
import { JWT, VENDOR_KEY } from '@visor/shared/secret-text';

export const PI_FORK_MAX_BYTES = 16 * 1024 * 1024;

export type PiForkSource = {
  conversationId: string;
  checkpointId: string;
  cwd: string;
  messages: readonly Message[];
  model?: { provider: string; modelId: string };
  thinkingLevel?: ModelThinkingLevel;
  hasContextBoundary: boolean;
  name?: string;
};

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

// Call under the application's admission lock, using only the ticket's main conversation.
export const capturePiForkSource = async (
  conversation: Conversation,
  context: Context,
  agent: Pick<AgentState, 'model' | 'thinkingLevel'>,
  cwd: string,
): Promise<PiForkSource> => {
  const canonicalCwd = await realpath(cwd);
  const view = await conversation.context(context);

  const identity = {
    conversationId: String(conversation.id),
    entries: view.entries.map((entry) => String(entry.id)),
    messages: view.messages,
    model: agent.model,
    thinkingLevel: agent.thinkingLevel,
    cwd: canonicalCwd,
  };

  return {
    conversationId: identity.conversationId,
    checkpointId: sha256(JSON.stringify(identity)),
    cwd: canonicalCwd,
    messages: view.messages,
    model: agent.model,
    thinkingLevel: agent.thinkingLevel,
    hasContextBoundary: view.head !== undefined,
  };
};

// A credential-like name set to a quoted value, or to a bare one that isn't code like
// `process.env.PASSWORD`, `config.password`, `getSecret()` or `$TOKEN`. Only those code roots are
// let through, since a real token can start with a word and a dot too, like `sk.eyJ1...`.
const CREDENTIAL_VALUE =
  /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|device[_-]?key|cookie|authorization|secret)\s*["']?\s*[:=]\s*(?:["'][^\s"',}]{8,}|(?!(?:process\.env|import\.meta\.env|config|settings|options|env)\.|[A-Za-z_$][\w$.]*\(|\$)[^\s"',}]{8,})/i;

const JWT_TOKEN = new RegExp(String.raw`(?<![\w-])${JWT.source}`);

const assertSafeTranscript = (json: string) => {
  const text = json.replaceAll(String.raw`\"`, '"').replaceAll(String.raw`\n`, '\n');

  if (
    /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|(?:Bearer|Basic)\s+[a-z0-9+/_.=-]{12,}/i.test(text) ||
    CREDENTIAL_VALUE.test(text) ||
    JWT_TOKEN.test(text) ||
    VENDOR_KEY.test(text) ||
    /(?:auth\.json|\.env(?:\.[a-z0-9_-]+)?)(?:\\n|\s|["'])[^\n]{0,80}(?:=|token|password)/i.test(
      text,
    )
  ) {
    throw new Error('Session export was blocked because the transcript may contain credentials.');
  }
};

const importNotice = (source: PiForkSource, name: string) =>
  `A copy of ${name}'s conversation${source.hasContextBoundary ? ' since its last compaction; older raw history is not included' : '; reviewer conversations and private app data are not included'}. It continues on its own: changes don't sync back, cancelled tasks aren't continued, and earlier system prompts and tools grant nothing here. Pi starts in a separate directory, not the task's checkout, and it is not a sandbox. Before working in that checkout, stop the task in the app and check its work and cleanup have finished.`;

const assertSettled = (message: Message) => {
  if (!Number.isFinite(message.timestamp) || message.timestamp < 0) {
    throw new Error('The main conversation has an invalid message timestamp.');
  }

  if (message.role === 'assistant' && ['pending', 'deferred'].includes(message.stopReason)) {
    throw new Error('Wait for the main conversation to settle before exporting partial replies.');
  }
};

const forkEntries = (
  source: PiForkSource,
  input: { id: string; ticketKey: string; createdAt: string },
) => {
  const entries: FileEntry[] = [
    {
      type: 'session',
      version: 3,
      id: input.id,
      timestamp: input.createdAt,
      cwd: source.cwd,
    },
  ];

  let parentId: string | null = null;

  const append = (entry: SessionEntry) => {
    entries.push(entry);
    parentId = entry.id;
  };

  const base = () => ({
    id: `e${entries.length}`,
    parentId,
    timestamp: input.createdAt,
  });

  for (const message of source.messages) {
    assertSettled(message);
    append({
      type: 'message',
      ...base(),
      timestamp: new Date(message.timestamp).toISOString(),
      message,
    });
  }

  // Pi also derives selection from assistant history, so current choices must follow it.
  if (source.model) append({ type: 'model_change', ...base(), ...source.model });

  if (source.thinkingLevel) {
    append({ type: 'thinking_level_change', ...base(), thinkingLevel: source.thinkingLevel });
  }

  const name = source.name || input.ticketKey;

  append({ type: 'session_info', ...base(), name: `${name} · Pi fork` });
  append({
    type: 'custom_message',
    ...base(),
    customType: 'durable.import-context',
    display: true,
    content: importNotice(source, name),
  });

  return entries;
};

export const buildPiForkJsonl = (
  source: PiForkSource,
  input: { id: string; ticketKey: string; createdAt: string },
) => {
  if (!source.messages.length) {
    throw new Error('The main conversation has no model context to fork.');
  }

  const timestamp = Date.parse(input.createdAt);

  if (!Number.isFinite(timestamp)) throw new Error('Invalid session creation time.');

  const jsonl = `${forkEntries(source, input)
    .map((entry) => JSON.stringify(entry))
    .join('\n')}\n`;

  if (Buffer.byteLength(jsonl) > PI_FORK_MAX_BYTES) {
    throw new Error('Session context exceeds the 16 MiB export limit; it was not truncated.');
  }

  assertSafeTranscript(jsonl);

  return { jsonl, bytes: Buffer.byteLength(jsonl), sha256: sha256(jsonl) };
};
