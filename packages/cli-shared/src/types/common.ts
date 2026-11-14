import type { z } from 'zod';

import type { aiUsageSchema } from '../features/ai-usage/config';

export type WorktreeConfig = {
  repo: string;
  root: string;
};

export type AiUsageConfig = z.output<typeof aiUsageSchema>;

export type NavigationRestore =
  | {
      kind: 'index';
      index: number;
    }
  | {
      kind: 'value';
      value: string;
    };

export type RunningProcess = {
  port: number;
  pid: number;
  process: string;
  detail: string;
};

export type Worktree = {
  name: string;
  path: string;
  branch: string;
};

export type HistoryEntry = {
  command: string;
  target?: string;
  type: 'run' | 'profile' | 'utility';
  env?: string;
  timestamp: string;
  duration?: number;
  exitCode?: number;
};
