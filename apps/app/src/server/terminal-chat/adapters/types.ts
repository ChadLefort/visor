import type {
  TerminalChatAgentState,
  TerminalChatHarness,
  TerminalChatQuestion,
} from '@visor/shared/terminal-chat';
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

/** A subagent a session started, whose transcript reads like a session's of the same harness. */
export type TranscriptSubagent = TranscriptCandidate & {
  /** Its name or type, as its harness records it. */
  name: string;
  description?: string;
  state: TerminalChatAgentState;
};

export type SubagentListing = {
  agents: TranscriptSubagent[];
  /** Where the harness records subagents starting and finishing, to read them again on a change. */
  watchPaths: string[];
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
  /** The subagents a session started, for a harness that records them. */
  subagents?: (session: TranscriptCandidate, home: string) => Promise<SubagentListing>;
  /** The session a running CLI process is in, for a harness that records it per process. */
  processSession?: (pid: number, home: string) => Promise<string | undefined>;
};

export type FileTranscriptAdapter = TranscriptAdapterBase & {
  /** `agentId` names the subagent to read, for a transcript that also holds other agents' entries. */
  parse: (raw: string, limit: number, agentId?: string) => ParsedTranscript;
  readSession?: never;
};

export type SessionTranscriptAdapter = TranscriptAdapterBase & {
  /** Direct session reader for SQLite-backed harnesses whose sessions do not live in per-session text files. */
  readSession: (sessionId: string, home: string, limit: number) => Promise<ParsedTranscript>;
  parse?: never;
};

export type TranscriptAdapter = FileTranscriptAdapter | SessionTranscriptAdapter;
