import type { TerminalChatHarness, TerminalChatQuestion } from '@visor/shared/terminal-chat';
import type { LiveTool, Message } from '@visor/shared/types';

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
  model?: string;
  contextTokens?: number;
  contextWindow?: number;
  question?: TerminalChatQuestion;
  pendingImages?: PendingLocalImage[];
  hasEarlier: boolean;
};

export type TranscriptAdapter = {
  harness: TerminalChatHarness;
  rootDir: (home: string) => string;
  discover: (cwd: string | undefined, home: string) => Promise<TranscriptCandidate[]>;
  parse: (raw: string, limit: number) => ParsedTranscript;
};
