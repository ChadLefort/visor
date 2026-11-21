import { readFileSync } from 'node:fs';

import {
  PROVIDER_USAGE_ANSWER_MS,
  PROVIDER_USAGE_PROTOCOL_VERSION,
  type ProviderUsageAccount,
  type ProviderUsageFamily,
  providerUsageFamily,
  type ProviderUsageRequest,
  type ProviderUsageSnapshot,
  ProviderUsageSnapshotSchema,
} from '@visor/shared/models/provider-usage';

import { within } from '@/server/cache/promises';
import { writeFileAtomicSync } from '@/server/files/write-atomic';

import { OutdatedCliError } from './provider-usage-protocol';
import {
  createProviderUsageTransport,
  type ProviderUsageTransport,
} from './provider-usage-transport';

export type ProviderUsageSelection = { provider: string };

export type ProviderUsageOptions = {
  /** Visor's CLI, or how to find it on each read. */
  executable?: string | (() => string);
  transport?: ProviderUsageTransport;
  now?: () => number;
  ttlMs?: number;
  deadlineMs?: number;
  /** Keeps each provider's last good reading here, so a restart or a failed read still shows it. */
  cacheFile?: string;
  /** The app's own visor, for when the one named is too old to read usage, and who to tell. */
  fallback?: Parameters<typeof createProviderUsageTransport>[1];
};

type Entry = {
  snapshot: ProviderUsageSnapshot;
  attemptedAt: number;
  receivedAt: number | null;
  controller: AbortController;
  pending: boolean;
  /** Failed reads in a row; each one doubles the wait, so a rate-limited provider gets a rest. */
  failures: number;
};

// A read gives up a little after visor would have answered, killed or not.
const DEADLINE_MS = PROVIDER_USAGE_ANSWER_MS + 1500;

const empty = (
  state: ProviderUsageSnapshot['state'],
  selection?: ProviderUsageSelection,
  family: ProviderUsageFamily | null = null,
  reason?: ProviderUsageSnapshot['reason'],
): ProviderUsageSnapshot => ({
  state,
  ...(reason ? { reason } : {}),
  providerId: selection?.provider ?? null,
  family,
  label: 'Provider account limits',
  account: null,
  observedAt: null,
  cacheAgeMs: null,
  stale: false,
});

type UsageContext = {
  options: ProviderUsageOptions;
  cache: Map<string, Entry>;
  operations: Set<Promise<unknown>>;
  now: () => number;
  ttl: number;
  transport: ProviderUsageTransport | undefined;
  closed: boolean;
  closing?: Promise<void>;
};

// Last good readings from before a restart, stale until the next read lands. Older shapes are skipped.
const restoreCache = ({ options, cache }: UsageContext) => {
  if (!options.cacheFile) return;

  try {
    const saved: unknown = JSON.parse(readFileSync(options.cacheFile, 'utf8'));
    const entries = typeof saved === 'object' && saved !== null ? Object.entries(saved) : [];

    for (const [key, value] of entries) {
      const { snapshot, receivedAt } = (value ?? {}) as {
        snapshot?: unknown;
        receivedAt?: unknown;
      };

      const parsed = ProviderUsageSnapshotSchema.safeParse(snapshot);

      if (!parsed.success || parsed.data.providerId !== key || typeof receivedAt !== 'number')
        continue;

      cache.set(key, {
        snapshot: { ...parsed.data, cacheAgeMs: 0, stale: true },
        attemptedAt: Number.NEGATIVE_INFINITY,
        receivedAt,
        pending: false,
        failures: 0,
        controller: new AbortController(),
      });
    }
  } catch {
    // No saved readings yet.
  }
};

const persistCache = ({ options, cache }: UsageContext) => {
  if (!options.cacheFile) return;

  const good = [...cache].filter(
    ([, entry]) => entry.receivedAt !== null && hasReadings(entry.snapshot.account),
  );

  try {
    writeFileAtomicSync(
      options.cacheFile,
      JSON.stringify(
        Object.fromEntries(
          good.map(([key, entry]) => [
            key,
            { snapshot: { ...entry.snapshot, state: 'ready' }, receivedAt: entry.receivedAt },
          ]),
        ),
      ),
    );
  } catch {
    // A missing cache only costs the reading after the next restart.
  }
};

// One entry per supported provider, so the cache stays as small as that list.
const cachedEntry = (
  { cache }: UsageContext,
  key: string,
  selection: ProviderUsageSelection,
  family: ProviderUsageFamily,
) => {
  const existing = cache.get(key);

  if (existing) return existing;

  const entry: Entry = {
    snapshot: empty('loading', selection, family),
    attemptedAt: Number.NEGATIVE_INFINITY,
    receivedAt: null,
    pending: false,
    failures: 0,
    controller: new AbortController(),
  };

  cache.set(key, entry);

  return entry;
};

// Whether an account reported anything to show: limits, or balances and spend beside them.
const hasReadings = (account: ProviderUsageAccount | null | undefined) =>
  Boolean(account?.limits.length || account?.readings?.length);

// A failed read keeps the last good limits, marked stale, until a read works. A sign-in that has
// to be renewed isn't a stale reading, so it says so plainly instead.
const keepLastGood = (current: Entry, account: ProviderUsageAccount | null, elapsed: number) => {
  const previous = current.snapshot.account;

  return account?.status === 'error' &&
    account.errorCode !== 'SIGN_IN_REQUIRED' &&
    previous &&
    hasReadings(previous)
    ? {
        ...previous,
        cacheAgeMs: previous.cacheAgeMs + elapsed,
        stale: true,
        ...(account.errorReason ? { errorReason: account.errorReason } : {}),
      }
    : account;
};

const observedState = (observed: ProviderUsageAccount | null): ProviderUsageSnapshot['state'] => {
  if (observed?.status === 'error') return 'error';

  if (
    observed?.status === 'success' &&
    (observed.limits.some((limit) => limit.percentage !== null || limit.amount) ||
      observed.readings?.length)
  )
    return 'ready';

  return 'unavailable';
};

const observedReason = (observed: ProviderUsageAccount | null) => {
  if (!observed || observed.status === 'not-configured') return 'account-not-configured' as const;

  if (observed.status === 'success' && observedState(observed) !== 'ready')
    return 'no-limits-reported' as const;

  return undefined;
};

const applyAccount = (
  context: UsageContext,
  current: Entry,
  account: ProviderUsageAccount | null,
) => {
  if (context.closed) return;

  const elapsed = current.receivedAt === null ? 0 : Math.max(0, context.now() - current.receivedAt);

  const observed = keepLastGood(current, account, elapsed);

  current.failures = account?.status === 'error' ? current.failures + 1 : 0;
  current.receivedAt = context.now();
  current.snapshot = {
    ...current.snapshot,
    state: observedState(observed),
    reason: observedReason(observed),
    cliPath: undefined,
    account: observed,
    observedAt: observed?.observedAt ?? null,
    cacheAgeMs: observed?.cacheAgeMs ?? 0,
    stale: observed?.stale ?? false,
  };
  persistCache(context);
};

// A visor too old to read usage says so, rather than leaving old readings as merely out of date.
const applyOutdated = (current: Entry, executable: string) => {
  current.failures++;
  current.snapshot = {
    ...current.snapshot,
    state: 'unavailable',
    reason: 'cli-outdated',
    cliPath: executable,
    account: null,
    observedAt: null,
    cacheAgeMs: null,
    stale: false,
  };
};

const applyFailure = (current: Entry) => {
  const { account } = current.snapshot;

  current.failures++;
  current.snapshot = {
    ...current.snapshot,
    state: hasReadings(account) ? 'ready' : 'error',
    stale: current.receivedAt !== null,
    account: account && { ...account, stale: true },
  };
};

const trackOperation = (
  context: UsageContext,
  transport: ProviderUsageTransport,
  request: ProviderUsageRequest,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();

  const operation = transport(request, signal);

  context.operations.add(operation);
  void operation.then(
    () => context.operations.delete(operation),
    () => context.operations.delete(operation),
  );

  return operation;
};

const startRead = (
  context: UsageContext,
  current: Entry,
  transport: ProviderUsageTransport,
  request: ProviderUsageRequest,
) => {
  current.pending = true;
  current.attemptedAt = context.now();
  current.controller = new AbortController();
  current.snapshot = { ...current.snapshot, state: 'loading', stale: current.receivedAt !== null };

  const signal = current.controller.signal;

  const timeout = setTimeout(
    () => current.controller.abort(),
    context.options.deadlineMs ?? DEADLINE_MS,
  );

  let cancel: () => void;

  const cancelled = new Promise<never>((_resolve, reject) => {
    cancel = () => reject(new Error('Usage is unavailable.'));
    signal.addEventListener('abort', cancel, { once: true });
  });

  void Promise.race([
    Promise.resolve().then(() => trackOperation(context, transport, request, signal)),
    cancelled,
  ])
    .then(
      (account) => applyAccount(context, current, account),
      (error: unknown) =>
        error instanceof OutdatedCliError
          ? applyOutdated(current, error.executable)
          : applyFailure(current),
    )
    .finally(() => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      current.pending = false;
      current.attemptedAt = context.now();
    });
};

const snapshotView = (context: UsageContext, entry: Entry): ProviderUsageSnapshot => {
  const elapsed = entry.receivedAt === null ? 0 : Math.max(0, context.now() - entry.receivedAt);

  const { account } = entry.snapshot;

  return {
    ...entry.snapshot,
    cacheAgeMs: entry.receivedAt === null ? null : (entry.snapshot.cacheAgeMs ?? 0) + elapsed,
    account: account && {
      ...account,
      limits: account.limits.map((limit) => ({ ...limit })),
      cacheAgeMs: account.cacheAgeMs + elapsed,
      stale: account.stale || entry.snapshot.state === 'loading',
    },
  };
};

const readSnapshot = (
  context: UsageContext,
  input?: ProviderUsageSelection,
): ProviderUsageSnapshot => {
  const selection = input && /^[a-zA-Z0-9_-]{1,100}$/.test(input.provider) ? input : undefined;

  if (context.closed)
    return empty(
      'unavailable',
      selection,
      selection ? providerUsageFamily(selection.provider) : null,
      'closed',
    );

  if (!selection) return empty('unavailable', undefined, null, 'provider-not-selected');

  const family = providerUsageFamily(selection.provider);
  const { transport } = context;

  if (!family) return empty('unavailable', selection, family, 'unsupported-provider');

  if (!transport) return empty('unavailable', selection, family, 'adapter-not-configured');

  const entry = cachedEntry(context, selection.provider, selection, family);

  if (
    !entry.pending &&
    context.now() - entry.attemptedAt >= context.ttl * 2 ** Math.min(entry.failures, 4)
  )
    startRead(context, entry, transport, {
      protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
      family,
    });

  return snapshotView(context, entry);
};

// Providers rate-limit their usage endpoints, so repeated presses share one read.
const REFRESH_SPACING_MS = 30_000;

// The next read of each provider asks it again, whatever the cache's age or its failures.
const refreshUsage = ({ cache, now }: UsageContext) => {
  for (const entry of cache.values()) {
    if (!entry.pending && now() - entry.attemptedAt >= REFRESH_SPACING_MS)
      entry.attemptedAt = -Infinity;
  }
};

// A provider's readings go, saved ones too, so the next read starts afresh: its source changed.
const forgetUsage = (context: UsageContext, provider: string) => {
  context.cache.get(provider)?.controller.abort();
  context.cache.delete(provider);
  persistCache(context);
};

const closeUsage = async (context: UsageContext) => {
  context.closed = true;

  for (const entry of context.cache.values()) entry.controller.abort();

  context.cache.clear();
  await within(Promise.allSettled([...context.operations]), 1500, []);
};

export const createProviderUsage = (options: ProviderUsageOptions) => {
  const context: UsageContext = {
    options,
    cache: new Map(),
    operations: new Set(),
    now: options.now ?? Date.now,
    // Providers rate-limit their usage endpoints, so read rarely and lean on the last good result.
    ttl: options.ttlMs ?? 300000,
    transport:
      options.transport ??
      (options.executable
        ? createProviderUsageTransport(options.executable, options.fallback)
        : undefined),
    closed: false,
  };

  restoreCache(context);

  return {
    readSnapshot: (input?: ProviderUsageSelection) => readSnapshot(context, input),
    /** Reads each provider read before again, once its wait between reads is over. */
    readAgain: () => {
      for (const provider of [...context.cache.keys()]) readSnapshot(context, { provider });
    },
    refresh: () => refreshUsage(context),
    /** Drops a provider's readings, when what it reads has changed. */
    forget: (provider: string) => forgetUsage(context, provider),
    close: () => {
      context.closing ??= closeUsage(context);

      return context.closing;
    },
  };
};
