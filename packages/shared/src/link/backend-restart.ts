import type { BackendStatus } from './link';

export const BACKEND_RESTART = {
  requestMs: 12_000,
  reconnectWithinMs: 90_000,
  readEveryMs: 1500,
  statusEveryMs: 15_000,
} as const;

export const BACKEND_RESTART_WORDS = {
  checking: 'Checking',
  checkingConnection: 'Checking connection…',
  connected: 'Connected',
  notReachable: 'Not reachable',
  restarting: 'Restarting',
  reconnecting: 'Reconnecting',
  unavailable: 'Restart unavailable: update Visor or restart locally',
  skippedUnavailable: 'Skipped: restart unavailable',
  skippedUnreachable: 'Skipped: not reachable',
  skippedRestarting: 'Skipped: already restarting',
  failedPrefix: 'Restart failed: ',
  timeout: 'Did not reconnect within 90 seconds. Check the backend on that device.',
  restartOne: 'Restart backend',
  restartAll: 'Restart all backends',
  restartingAll: 'Restarting backends…',
  confirmOne: 'Restart {name}?',
  confirmAll: 'Restart all linked backends?',
  confirmBody:
    'Connected windows will briefly disconnect. Running conversations resume through Pi Durable after a safe shutdown. A backend that cannot close safely will not be replaced.',
  confirmAllNote:
    'Other instances restart one at a time, then this instance last. Unreachable instances are skipped and reported below. Keep this settings page open until the group finishes.',
} as const;

const WORDS = BACKEND_RESTART_WORDS;

type Status = Pick<BackendStatus, 'bootId' | 'available' | 'restarting' | 'error'>;

export type Boot = Pick<BackendStatus, 'bootId' | 'restarting' | 'error'>;

type BackendNote = {
  progress?: string;
  pending: boolean;
  read: 'loading' | 'failed' | 'read';
  backend?: Status;
  update?: { note: string; failed?: boolean; running: boolean };
};

export const backendNote = ({ progress, pending, read, backend, update }: BackendNote) => {
  if (progress && (progress !== WORDS.connected || pending)) return progress;

  if (update?.running || update?.failed) return update.note;

  if (read === 'failed' || (read === 'read' && !backend)) return WORDS.notReachable;

  if (backend?.error) return backend.error;

  if (backend?.restarting) return WORDS.restarting;

  if (!backend) return WORDS.checkingConnection;

  return backend.available ? (update?.note ?? WORDS.connected) : WORDS.unavailable;
};

export const restartSkip = (backend?: Status | null) => {
  if (!backend) return WORDS.skippedUnreachable;

  if (!backend.available || !backend.bootId) return WORDS.skippedUnavailable;

  return backend.restarting ? WORDS.skippedRestarting : undefined;
};

export const canRestart = (backend?: Status | null) => restartSkip(backend) === undefined;

// oxlint-disable-next-line visor/comments -- why the order matters
// This instance relays the others' restarts, so restarting it first would cut the rest off.
export const restartOrder = (urls: readonly string[], self: string) =>
  [...new Set(urls)].sort((a, b) => Number(a === self) - Number(b === self));

type BootState = { state: 'wait' } | { state: 'back' } | { state: 'failed'; error: string };

export const bootState = (boot: Boot | null | undefined, before: string): BootState => {
  if (boot?.error) return { state: 'failed', error: boot.error };

  return boot && boot.bootId !== before && !boot.restarting ? { state: 'back' } : { state: 'wait' };
};
