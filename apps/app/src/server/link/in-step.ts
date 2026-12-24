import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import type { LinkSync } from '@visor/shared/link/link';
import type { HeldReminders } from '@visor/shared/needs-you/needs-you-calendar';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { createKeyedRateLimit } from '~/server/runtime/rate-limit';

import { nextStamp } from './config';
import type { LinkConfig } from './config';
import { groupAuthority } from './group-document';
import { TELL_REST_MS } from './linked-now';
import { linkSync, manifest, receiveRecords, syncedKinds, syncRecords } from './records';
import type { parseRecordsRequest, Refused } from './records';
import { leads, notice, others, save, tradeWith } from './trade';
import type { LinkState } from './trade';

const logger = getLogger(['visor', 'link', 'records']);

const TRADES_PER_MINUTE = 60;

const AnswerSchema = z.object({ digest: z.string().check(z.maxLength(64)) });

export type Channel = {
  isAway: (url: string) => boolean;
  answers: (url: string) => Promise<boolean>;
  lined: (url: string) => boolean;
  reached: (url: string) => void;
  sync: (digest: string) => void;
};

const targetsOf = (current: LinkConfig) =>
  leads(current)
    ? others(current.group, current.self).map((member) => member.url)
    : [current.group.master];

const digestOf = async (state: LinkState, current: LinkConfig) => {
  const kinds = await Promise.all(
    syncedKinds(state, current).map(async ({ kind, store }) => [
      kind,
      manifest(await store.read(current.self)),
    ]),
  );

  return createHash('sha256')
    .update(JSON.stringify([current.group.signed, current.shared, current.own, kinds]))
    .digest('hex');
};

const createAway = () => {
  let away: string | undefined;

  return {
    known: () => away !== undefined,
    missed: (error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);

      if (away === reason) return;

      away = reason;
      logger.warning('The linked-instance sync is waiting: {reason}', { reason });
    },
    answered: () => {
      if (away === undefined) return;

      away = undefined;
      logger.info('The linked-instance sync is working again.');
    },
  };
};

const setSwitches = (state: LinkState, choice: Partial<LinkSync>) =>
  state.serial(async () => {
    const current = state.config;

    if (!current) {
      throw new RequestError('invalid-request', 'This instance isn’t linked yet.');
    }

    const value = { ...linkSync(current) };

    if (choice.todos !== undefined) value.todos = choice.todos;

    if (choice.calendar !== undefined) value.calendar = choice.calendar;

    current.shared = {
      ...current.shared,
      sync: { value, at: nextStamp(state.now(), current.shared.sync?.at) },
    };
    await save(state);
  });

const exchange = async (
  state: LinkState,
  refused: Refused,
  current: LinkConfig,
  peer: string,
  mayTrade: (peer: string) => Promise<boolean>,
) => {
  const seen = new Set<string>();

  for (;;) {
    const digest = await digestOf(state, current);

    if (!(await mayTrade(peer))) return { digest, untraded: undefined };

    const untraded = await tradeWith(state, current, peer).then(
      () => undefined,
      (error: unknown) => ({ error }),
    );

    if (untraded && leads(current)) throw untraded.error;

    const moved = await syncRecords({ state, refused, current, peer, seen });

    if (untraded || !moved || state.config !== current) return { digest, untraded };
  }
};

const createPace = () => {
  const trades = createKeyedRateLimit({ limit: TRADES_PER_MINUTE });
  const warnings = createKeyedRateLimit({ limit: 1 });
  let closed = false;

  const mayTrade = async (peer: string) => {
    if (!trades.take(peer)) {
      if (warnings.take(peer)) {
        logger.warning(
          'The linked-instance sync traded {limit} times in a minute with {peer}, so it slows down.',
          { limit: TRADES_PER_MINUTE, peer },
        );
      }

      await Bun.sleep(TELL_REST_MS);
    }

    return !closed;
  };

  return {
    mayTrade,
    close: () => {
      closed = true;
    },
  };
};

const createAgreements = () => {
  const agreed = new Map<string, string>();
  const failed = new Map<string, string>();
  const forgotten = new Set<string>();

  return {
    begin: (peer: string) => {
      forgotten.delete(peer);
    },
    agree: (peer: string, digest: string) => {
      failed.delete(peer);

      if (!forgotten.has(peer)) agreed.set(peer, digest);
    },
    fail: (peer: string, digest: string) => {
      const first = failed.get(peer) !== digest;

      agreed.delete(peer);
      failed.set(peer, digest);

      return first;
    },
    agrees: (peer: string, digest: string) => agreed.get(peer) === digest,
    failedAt: (peer: string, digest: string) => failed.get(peer) === digest,
    failed: (peer: string) => failed.has(peer),
    forget: (peer: string) => {
      agreed.delete(peer);
      failed.delete(peer);
      forgotten.add(peer);
    },
    startOver: () => agreed.clear(),
    clear: () => {
      agreed.clear();
      failed.clear();
    },
  };
};

const createTrading = (
  state: LinkState,
  channel: Channel,
  refused: Refused,
  tradeAgain: () => void,
) => {
  const agreements = createAgreements();
  const again = new Set<string>();
  const direct = new Set<string>();
  const away = createAway();
  const { mayTrade, close } = createPace();

  const failedWith = async (peer: string, digest: string) => {
    const first = agreements.fail(peer, digest);

    if ((await channel.answers(peer)) && first) {
      again.add(peer);
      tradeAgain();
    }
  };

  const tradeOne = async (current: LinkConfig, peer: string, digest: string) => {
    const follows = !leads(current);

    agreements.begin(peer);

    try {
      const { digest: settled, untraded } = await exchange(state, refused, current, peer, mayTrade);

      if (follows) away.answered();

      if (untraded) {
        await failedWith(peer, digest);

        return;
      }

      if (state.unsaved) agreements.forget(peer);
      else agreements.agree(peer, settled);

      channel.reached(peer);
    } catch (error) {
      if (follows) away.missed(error);

      await failedWith(peer, digest);
    }
  };

  const waits = (current: LinkConfig, peer: string, digest: string) => {
    if (again.delete(peer)) return false;

    return agreements.failedAt(peer, digest) || (leads(current) && channel.isAway(peer));
  };

  const pass = async () => {
    const current = state.config;

    if (!current) {
      agreements.clear();
      away.answered();

      return;
    }

    if (state.unsaved) agreements.startOver();

    state.unsaved = false;

    const asked = new Set(direct);

    direct.clear();
    await state.serial(() => notice(state, current));

    const digest = await digestOf(state, current);

    if (leads(current)) away.answered();

    channel.sync(digest);

    const peers = targetsOf(current).filter(
      (peer) =>
        (!channel.lined(peer) || asked.has(peer)) &&
        !agreements.agrees(peer, digest) &&
        !waits(current, peer, digest),
    );

    await Promise.all(peers.map((peer) => tradeOne(current, peer, digest)));

    await state.serial(async () => {
      if (state.config) await save(state);
    });
  };

  return {
    pass,
    away,
    failed: agreements.failed,
    forget: agreements.forget,
    reachHolder: () => {
      const holder = state.config && groupAuthority(state.config.group)?.holder;

      if (holder) direct.add(holder);
    },
    close,
  };
};

export const createInStep = (state: LinkState, channel: Channel) => {
  const refused: Refused = { todos: new Map(), events: new Map() };
  let running: Promise<void> | undefined;
  let due = false;
  let closed = false;

  const digests = new Map<string, string>();

  const trading = createTrading(state, channel, refused, () => {
    due = true;
  });

  const run = async () => {
    while (due && !closed) {
      due = false;

      try {
        await trading.pass();
      } catch (error) {
        if (!closed) trading.away.missed(error);
      }
    }

    running = undefined;
  };

  const changed = () => {
    due = true;
    running ??= run();

    return running;
  };

  const retry = (peer: string) => {
    trading.forget(peer);

    return changed();
  };

  return {
    changed,
    retry,
    announce: () => {
      trading.reachHolder();

      return changed();
    },
    digest: async () => {
      const { config } = state;

      return config && digestOf(state, config);
    },
    answered: (peer: string, answer: unknown) => {
      const digest = AnswerSchema.safeParse(answer).data?.digest;

      if (!digest || peer !== state.config?.group.master) return false;

      const missed = trading.failed(peer) && !running;

      if (digests.get(peer) !== digest || missed) {
        digests.set(peer, digest);
        void retry(peer);
      }

      return true;
    },
    heard: (peer: string) => {
      if (trading.failed(peer)) void retry(peer);
    },
    askLeader: async () => {
      const { config } = state;

      if (config && !leads(config)) await channel.answers(config.group.master);
    },
    setSwitches: async (choice: Partial<LinkSync>) => {
      await setSwitches(state, choice);
      await changed();
    },
    receive: (request: ReturnType<typeof parseRecordsRequest>) =>
      receiveRecords(state, refused, request),
    held: (): HeldReminders => {
      const { config } = state;
      const sync = linkSync(config);
      const following = Boolean(config && !leads(config));

      return {
        todos: following && sync.todos,
        events: following && sync.calendar,
        away: following && (trading.away.known() || channel.isAway(config?.group.master ?? '')),
      };
    },
    close: () => {
      closed = true;
      trading.close();
    },
  };
};
