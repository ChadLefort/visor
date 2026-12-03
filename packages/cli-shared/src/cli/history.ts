import { z } from 'zod';

import { readState, writeState } from './state';

export type HistoryEntry = {
  command: string;
  target?: string;
  type: 'run' | 'profile' | 'utility';
  env?: string;
  timestamp: string;
  duration?: number;
  exitCode?: number;
};

const FILE = 'history.json';
const MAX_ENTRIES = 200;

const entrySchema = z.object({
  command: z.string(),
  target: z.string().optional(),
  type: z.enum(['run', 'profile', 'utility']),
  env: z.string().optional(),
  timestamp: z.string(),
  duration: z.number().optional(),
  exitCode: z.number().optional(),
});

export const loadHistory = (cli: string): HistoryEntry[] => {
  try {
    const json: unknown = JSON.parse(readState(cli, FILE) ?? '[]');

    return Array.isArray(json)
      ? json.flatMap((entry) => entrySchema.safeParse(entry).data ?? [])
      : [];
  } catch {
    return [];
  }
};

export const appendHistory = (cli: string, entry: HistoryEntry) => {
  writeState(cli, FILE, JSON.stringify([...loadHistory(cli), entry].slice(-MAX_ENTRIES), null, 2));
};

export const formatDuration = (ms: number): string => {
  if (ms < 1000) return '< 1s';

  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return minutes === 0 ? `${seconds}s` : `${minutes}m ${seconds}s`;
};
