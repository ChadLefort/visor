import type { RunningProcess } from '../../../types/common';

export type KillProcessesStep = 'select' | 'confirm' | 'killing' | 'result';

export type KillProcessResult =
  { ok: true; data: { method: string } } | { ok: false; error: string } | null;

export type KillableProcess = RunningProcess;
