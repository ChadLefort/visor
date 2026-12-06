import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import type {
  TerminalChatAgentState,
  TerminalChatHarness,
  TerminalChatQuestion,
} from '@visor/shared/terminal/terminal-chat';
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

export type TranscriptSubagent = TranscriptCandidate & {
  name: string;
  description?: string;
  state: TerminalChatAgentState;
};

export type SubagentListing = {
  agents: TranscriptSubagent[];
  watchPaths: string[];
};

export type ParsedTranscript = {
  messages: Message[];
  artifacts?: ClaudeArtifact[];
  tools: LiveTool[];
  thinkingLevel?: ThinkingLevel;
  model?: string;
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

export type ScreenPart = { thinking: string } | { text: string };

type TranscriptAdapterBase = {
  harness: TerminalChatHarness;
  rootDir: (home: string) => string;
  discover: (cwd: string | undefined, home: string) => Promise<TranscriptCandidate[]>;
  extraWatchPaths?: (sessionId: string | null, home: string) => string[];
  enrich?: (
    parsed: ParsedTranscript,
    context: TranscriptEnrichContext,
  ) => Promise<ParsedTranscript>;
  screenQuestion?: (screen: string) => TerminalChatQuestion | undefined;
  screenParts?: (screen: string) => ScreenPart[];
  screenDraft?: (screen: string) => string | undefined;
  subagents?: (session: TranscriptCandidate, home: string) => Promise<SubagentListing>;
  /** The session a running CLI process is in, for a harness that records it per process. */
  processSession?: (pid: number, home: string) => Promise<string | null | undefined>;
};

export type FileTranscriptAdapter = TranscriptAdapterBase & {
  parse: (raw: string, limit: number, agentId?: string) => ParsedTranscript;
  readSession?: never;
};

export type SessionTranscriptAdapter = TranscriptAdapterBase & {
  readSession: (sessionId: string, home: string, limit: number) => Promise<ParsedTranscript>;
  parse?: never;
};

export type TranscriptAdapter = FileTranscriptAdapter | SessionTranscriptAdapter;
