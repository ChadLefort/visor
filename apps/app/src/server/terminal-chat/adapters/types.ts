import type { TerminalChatHarness, TerminalChatQuestion } from '@visor/shared/terminal-chat';
import type { LiveTool, Message, ThinkingLevel } from '@visor/shared/types';

import type { PendingLocalImage } from '../images';

export type TranscriptCandidate = {
  id: string;
  filePath: string;
  cwd?: string;
  title?: string;
  createdAt?: number;
  updatedAt: number;
};

export type ParsedTranscript = {
  messages: Message[];
  tools: LiveTool[];
  thinking?: string;
  thinkingLevel?: ThinkingLevel;
  model?: string;
  /** Timestamp (ms) of the latest model observation in the transcript, used for live settings overrides. */
  lastModelAtMs?: number;
  contextTokens?: number;
  contextWindow?: number;
  question?: TerminalChatQuestion;
  pendingImages?: PendingLocalImage[];
  hasEarlier: boolean;
};

export type TranscriptEnrichContext = {
  sessionId: string | null;
  raw: string;
  home: string;
  limit: number;
};

type TranscriptAdapterBase = {
  harness: TerminalChatHarness;
  rootDir: (home: string) => string;
  discover: (cwd: string | undefined, home: string) => Promise<TranscriptCandidate[]>;
  /** Companion files (such as DB WALs or CLI settings) whose changes should also trigger a refresh. */
  extraWatchPaths?: (sessionId: string | null, home: string) => string[];
  /** Optional post-parse enrichment from companion files (e.g. error steps or live settings). */
  enrich?: (
    parsed: ParsedTranscript,
    context: TranscriptEnrichContext,
  ) => Promise<ParsedTranscript>;
  /** A question the agent's menu asks on its screen, for one its transcript doesn't hold. */
  screenQuestion?: (screen: string) => TerminalChatQuestion | undefined;
};

export type FileTranscriptAdapter = TranscriptAdapterBase & {
  parse: (raw: string, limit: number) => ParsedTranscript;
  readSession?: never;
};

export type SessionTranscriptAdapter = TranscriptAdapterBase & {
  /** Direct session reader for SQLite-backed harnesses whose sessions do not live in per-session text files. */
  readSession: (sessionId: string, home: string, limit: number) => Promise<ParsedTranscript>;
  parse?: never;
};

export type TranscriptAdapter = FileTranscriptAdapter | SessionTranscriptAdapter;
