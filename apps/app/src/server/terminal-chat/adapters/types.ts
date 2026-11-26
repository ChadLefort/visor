import type { TerminalChatHarness } from '@visor/shared/terminal-chat';
import type { LiveTool, Message } from '@visor/shared/types';

export type TranscriptCandidate = {
  id: string;
  filePath: string;
  cwd?: string;
  title?: string;
  updatedAt: number;
};

export type ParsedTranscript = {
  messages: Message[];
  tools: LiveTool[];
  thinking?: string;
  model?: string;
  hasEarlier: boolean;
};

export type TranscriptAdapter = {
  harness: TerminalChatHarness;
  rootDir: (home: string) => string;
  discover: (cwd: string | undefined, home: string) => Promise<TranscriptCandidate[]>;
  parse: (raw: string, limit: number) => ParsedTranscript;
};
