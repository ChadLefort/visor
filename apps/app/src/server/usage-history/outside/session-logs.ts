import type { Usage } from '@earendil-works/pi-ai';

export type LoggedResponse = {
  id: string;
  session: string;
  cwd: string;
  at: number;
  provider: string;
  model: string;
  usage: Omit<Usage, 'totalTokens' | 'cost'>;
  cost?: number;
};

export type SessionLogs = {
  folders: (env: NodeJS.ProcessEnv) => string[];
  marks: readonly string[];
  reader: () => (line: unknown) => LoggedResponse[];
};
