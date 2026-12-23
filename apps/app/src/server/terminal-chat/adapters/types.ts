import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import type { LiveTool, Message } from '@visor/shared/chats/transcript';
import type { ThinkingLevel } from '@visor/shared/models/model-options';
import type {
  TerminalChatAgentState,
  TerminalChatHarness,
  TerminalChatKeyStep,
  TerminalChatQuestion,
  TerminalChatQueued,
  TerminalChatSent,
} from '@visor/shared/terminal/terminal-chat';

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

export type TranscriptWorkflow = {
  id: string;
  name: string;
  state: TerminalChatAgentState;
  agents: TranscriptSubagent[];
};

export type SubagentListing = {
  agents: TranscriptSubagent[];
  workflows?: TranscriptWorkflow[];
  watchPaths: string[];
};

export type TranscriptQueue = {
  received: (TerminalChatSent & { id: string })[];
  waiting: { at: number; prompt: TerminalChatQueued }[];
};

export type ScreenApproval = {
  name: string;
  detail?: string;
  allow?: TerminalChatKeyStep[];
};

export type ParsedTranscript = {
  messages: Message[];
  artifacts?: ClaudeArtifact[];
  tools: LiveTool[];
  thinkingLevel?: ThinkingLevel;
  lastThinkingAtMs?: number;
  model?: string;
  lastModelAtMs?: number;
  contextTokens?: number;
  contextWindow?: number;
  question?: TerminalChatQuestion;
  pendingImages?: PendingLocalImage[];
  queue?: TranscriptQueue;
  hasEarlier: boolean;
};

export type TranscriptEnrichContext = {
  sessionId: string | null;
  raw: string;
  home: string;
  limit: number;
  pid?: number;
};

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
  screenApproval?: (screen: string) => ScreenApproval | undefined;
  screenReplies?: (screen: string) => string[];
  screenDraft?: (screen: string) => string | undefined;
  // oxlint-disable-next-line visor/comments
  /**
   * A dialog a typed command can raise, which Enter accepts: the owner chose the command in chat,
   * where the terminal's dialog doesn't show.
   */
  commandConfirmation?: { command: RegExp; shown: (screen: string) => boolean };
  subagents?: (
    session: TranscriptCandidate,
    home: string,
    pid?: number,
  ) => Promise<SubagentListing>;
  sendNow?: { keys: readonly string[]; onePerPress: boolean };
  /** The session a running CLI process is in, for a harness that records it per process. */
  processSession?: (pid: number, home: string) => Promise<string | null | undefined>;
};

/** One transcript as it is written, which keeps what it has read. */
export type TranscriptReader = {
  add: (text: string) => void;
  parse: (limit: number, agentId?: string) => ParsedTranscript;
};

export type TranscriptParser = {
  parse: (raw: string, limit: number, agentId?: string) => ParsedTranscript;
  open: () => TranscriptReader;
};

export type FileTranscriptAdapter = TranscriptAdapterBase &
  TranscriptParser & {
    readSession?: never;
  };

export type SessionTranscriptAdapter = TranscriptAdapterBase & {
  readSession: (sessionId: string, home: string, limit: number) => Promise<ParsedTranscript>;
  parse?: never;
  open?: never;
};

export type TranscriptAdapter = FileTranscriptAdapter | SessionTranscriptAdapter;
