import type { AntigravityQuotaSnapshot } from 'pi-antigravity-acp-provider/src/acp/usage-quota.ts';

import { antigravityLimits } from './quota';
import { ANTIGRAVITY, isSignInError, readAntigravityQuota } from './usage';

/**
 * Where Pi extensions ask for Antigravity's usage. Requests and answers follow pi-usage's read-only
 * usage API v1 (`usage:query:v1`), on a channel of their own: pi-usage answers that one for every
 * provider, so which answer a statusline got would depend on which extension loaded first.
 */
const ANTIGRAVITY_USAGE_QUERY = 'antigravity:usage:query:v1';

// How long a reading holds: the runtime reads Antigravity again only after a minute.
const FRESH_MS = 60_000;

type UnavailableReason = 'unsupported' | 'auth-unavailable' | 'query-failed' | 'cancelled';

type UsageResult =
  | {
      status: 'ready';
      providerId: string;
      source: 'refresh';
      expiresAt: number;
      report: ReturnType<typeof usageReport>;
    }
  | { status: 'unavailable'; providerId: string; reason: UnavailableReason; message?: string };

type UsageRequest = {
  providerId?: string;
  signal: AbortSignal;
  respond: (result: Promise<UsageResult>) => boolean;
};

const isRequest = (value: unknown): value is UsageRequest =>
  typeof value === 'object' &&
  value !== null &&
  'respond' in value &&
  typeof value.respond === 'function' &&
  'signal' in value &&
  value.signal instanceof AbortSignal &&
  (!('providerId' in value) ||
    value.providerId === undefined ||
    typeof value.providerId === 'string');

/** Antigravity's quota as a usage API v1 report: each group's windows, as shares used. */
const usageReport = (snapshot: AntigravityQuotaSnapshot) => ({
  providerId: ANTIGRAVITY,
  providerName: 'Antigravity',
  capturedAt: snapshot.at,
  source: 'antigravity-usage',
  semantics: { kind: 'consumer-subscription' as const, label: 'Google AI plan' },
  buckets: antigravityLimits(snapshot).map(({ group, window, windowMinutes, used, resetsAt }) => ({
    id: `${group}:${window}`,
    label: window,
    groupId: group,
    groupLabel: group,
    used,
    remaining: 100 - used,
    limit: 100,
    unit: 'percent' as const,
    ...(windowMinutes ? { windowMinutes } : {}),
    ...(resetsAt ? { resetsAt: resetsAt.getTime() } : {}),
  })),
  metrics: [],
});

const unavailable = (reason: UnavailableReason, message?: string): UsageResult => ({
  status: 'unavailable',
  providerId: ANTIGRAVITY,
  reason,
  ...(message ? { message } : {}),
});

const answer = async (signal: AbortSignal): Promise<UsageResult> => {
  try {
    const snapshot = await readAntigravityQuota(signal);

    return {
      status: 'ready',
      providerId: ANTIGRAVITY,
      source: 'refresh',
      expiresAt: snapshot.at + FRESH_MS,
      report: usageReport(snapshot),
    };
  } catch (error) {
    if (signal.aborted) return unavailable('cancelled');

    if (isSignInError(error))
      return unavailable('auth-unavailable', 'Sign in to Antigravity again.');

    return unavailable('query-failed', error instanceof Error ? error.message : undefined);
  }
};

type Events = { on: (channel: string, handler: (data: unknown) => void) => () => void };

/** Answers every request for Antigravity's usage on its channel; returns how to stop. */
export const serveAntigravityUsage = (events: Events) =>
  events.on(ANTIGRAVITY_USAGE_QUERY, (data) => {
    if (!isRequest(data)) return;

    if (data.providerId !== undefined && data.providerId !== ANTIGRAVITY) {
      data.respond(Promise.resolve(unavailable('unsupported')));

      return;
    }

    data.respond(answer(data.signal));
  });
