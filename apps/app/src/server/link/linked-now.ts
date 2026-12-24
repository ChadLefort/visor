import { getLogger } from '@logtape/logtape';
import { LINK_CHANGED_PATH, LINK_NOW_PATH, LinkedItemsSchema } from '@visor/shared/link/link';
import type { LinkedVm } from '@visor/shared/link/link';
import { seenFrom, vmHere } from '@visor/shared/link/vm-address';

import { createAwayWatch } from '~/server/cache/away';
import { createPromiseCache } from '~/server/cache/promises';
import { SharedNeedsSchema } from '~/server/needs/linked-needs';
import type { LinkedNeedsNow } from '~/server/needs/linked-needs';

import { BRIEF_CALL_MS } from './peer-call';
import { call, others } from './trade';
import type { LinkState } from './trade';

const logger = getLogger(['visor', 'link', 'now']);

type LinkedEntry = LinkedNeedsNow[number];

type Instance = LinkedEntry['instance'];

// oxlint-disable-next-line visor/comments -- an instance on an older Visor sends no word of a change
/**
 * How long an answer stands without word from its instance. Each says when what it shares changes,
 * so this covers only what nobody says: a message that was lost, an older Visor that sends none,
 * and a todo or event that came due there without a write.
 */
const LINKED_NOW_MS = 30_000;

export const TELL_REST_MS = 750;

const readShared = (answer: unknown) => {
  const now = LinkedItemsSchema.safeParse(answer).data;
  const shared = SharedNeedsSchema.safeParse(answer).data;

  return (
    now && {
      items: now.items,
      ...(now.splits ? { splits: now.splits } : {}),
      ...(now.commands === undefined ? {} : { commands: now.commands }),
      ...(now.standings ? { standings: now.standings } : {}),
      ...(now.vms ? { vms: now.vms } : {}),
      ...(shared?.needs ? { needs: shared.needs } : {}),
      ...(shared?.hiding ? { hiding: shared.hiding } : {}),
      ...(shared?.complete === undefined ? {} : { complete: shared.complete }),
    }
  );
};

const signatureOf = (answer: unknown) => JSON.stringify(readShared(answer));

export const peersOf = ({ config }: LinkState) => (config ? others(config.group, config.self) : []);

export const otherInstance = (state: LinkState, url: string) =>
  peersOf(state).find((item) => item.url === url);

export const vmsOf = (state: LinkState) => [
  ...state.options.vms().map(vmHere),
  ...peersOf(state).flatMap((member) =>
    (state.vms.get(member.url) ?? []).map((vm) => seenFrom(vmHere(vm), member)),
  ),
  ...(state.options.given?.() ?? []),
];

const position = (state: LinkState, url: string) =>
  (state.config?.group.members.findIndex((member) => member.url === url) ?? -1) + 1;

type HeardVms = (url: string, vms: readonly LinkedVm[]) => void;

type Heard = {
  back: (url: string) => unknown;
  answered: (url: string, answer: unknown) => void;
  say: (url: string) => boolean;
};

const askNow = async (
  state: LinkState,
  instance: Instance,
  heardVms: HeardVms,
  heard: Heard,
): Promise<LinkedEntry> => {
  const options = { timeoutMs: BRIEF_CALL_MS, name: instance.name };
  const answer = await call(state, instance.url, LINK_NOW_PATH, {}, options);
  const shared = readShared(answer);

  state.options.heardNow(instance.url, answer);
  heard.answered(instance.url, answer);

  if (!shared) {
    return {
      instance,
      items: [],
      unreadable: true,
      error: `${instance.name} sent an answer this instance can't read.`,
    };
  }

  const { vms = [], ...entry } = shared;

  heardVms(instance.url, vms);

  return { instance, ...entry };
};

const createWatchers = () => {
  const watchers = new Set<() => void>();
  let changes = 0;

  return {
    count: () => changes,
    any: () => watchers.size > 0,
    changed: () => {
      changes += 1;

      for (const watcher of watchers) watcher();
    },
    watch: (watcher: () => void) => {
      watchers.add(watcher);

      return () => {
        watchers.delete(watcher);
      };
    },
  };
};

const createVms = (state: LinkState) => {
  const watchers = createWatchers();

  return {
    heardVms: (url: string, vms: readonly LinkedVm[]) => {
      if (Bun.deepEquals(state.vms.get(url) ?? [], vms)) return;

      state.vms.set(url, vms);
      watchers.changed();
    },
    vmsChanged: watchers.changed,
    watchVms: watchers.watch,
  };
};

const createReading = (state: LinkState, heardVms: HeardVms, heard: Heard) => {
  const watchers = createWatchers();
  const signatures = new Map<string, string>();

  const answers = createPromiseCache<string, LinkedEntry>({
    ttlMs: LINKED_NOW_MS,
    maxEntries: Infinity,
    now: state.now,
  });

  const ask = async (instance: Instance) => {
    const entry = await askNow(state, instance, heardVms, heard);
    const signature = JSON.stringify(entry);
    const before = signatures.get(instance.url);

    signatures.set(instance.url, signature);

    if (before !== undefined && before !== signature) watchers.changed();

    return entry;
  };

  const away = createAwayWatch({
    ask: async (url) => {
      const instance = otherInstance(state, url);

      if (!instance) return undefined;

      await answers.read(url, () => ask(instance), true);

      return true;
    },
    changed: (url, gone) => {
      if (gone) {
        logger.info('Linked instance {position} is away: {reason}', {
          position: position(state, url),
          reason: away.reason(url),
        });
      } else {
        logger.info('Linked instance {position} is back.', { position: position(state, url) });
        void heard.back(url);
      }

      watchers.changed();
    },
  });

  const read = async (instance: Instance, refresh = false): Promise<LinkedEntry> => {
    const reason = away.reason(instance.url);

    if (reason) return { instance, items: [], error: reason };

    try {
      return { ...(await answers.read(instance.url, () => ask(instance), refresh)), instance };
    } catch (error) {
      const missed = error instanceof Error ? error.message : `${instance.name} didn't answer.`;

      away.missed(instance.url, missed);

      return { instance, items: [], error: missed };
    }
  };

  const look = (url: string) => {
    const instance = otherInstance(state, url);

    if (!instance) return;

    if (away.reason(url)) away.retry(url);
    else void read(instance, true);
  };

  return {
    look,
    linkedNow: async (): Promise<LinkedNeedsNow> => {
      const entries = await Promise.all(peersOf(state).map((instance) => read(instance)));

      return entries.filter(({ instance }) => otherInstance(state, instance.url));
    },
    nowOn: async (url: string) => {
      const instance = otherInstance(state, url);

      return instance && read(instance);
    },
    linkedChanges: watchers.count,
    watchLinked: watchers.watch,
    heardFrom: away.retry,
    isAway: (url: string) => away.reason(url) !== undefined,
    answers: async (url: string) => {
      const instance = otherInstance(state, url);

      if (instance) await read(instance, true);

      return away.reason(url) === undefined;
    },
    heardChange: (url: string) => {
      if (away.reason(url) || watchers.any()) look(url);
      else answers.forget(url);
    },
    close: away.close,
  };
};

const createTelling = (state: LinkState, say: Heard['say']) => {
  const answered = new Map<string, string>();
  let resting: ReturnType<typeof setTimeout> | undefined;
  let telling = false;
  let due = false;
  let changes = 0;

  const tell = (url: string) => {
    if (!otherInstance(state, url) || say(url)) return;

    void call(state, url, LINK_CHANGED_PATH, {}, { timeoutMs: BRIEF_CALL_MS }).catch(
      (error: unknown) => {
        logger.debug('A linked instance could not be told of a change: {error}', { error });
      },
    );
  };

  const tellChanged = async () => {
    const signature = signatureOf(await state.options.nowItems());

    for (const [url, last] of answered) {
      if (last === signature) continue;

      answered.delete(url);
      tell(url);
    }
  };

  const round = () => {
    resting = undefined;

    if (!due || !answered.size) {
      telling = false;

      return;
    }

    due = false;
    telling = true;

    void tellChanged()
      .catch((error: unknown) => {
        logger.warning('What this instance shares could not be read: {error}', { error });
      })
      .finally(() => {
        resting = setTimeout(round, TELL_REST_MS);
        resting.unref?.();
      });
  };

  const check = () => {
    due = true;

    if (!telling) round();
  };

  return {
    nowFor: async (url: string) => {
      const before = changes;
      const answer = await state.options.nowItems();

      answered.set(url, signatureOf(answer));

      if (changes !== before) check();

      return answer;
    },
    sharedChanged: () => {
      changes += 1;
      check();
    },
    close: () => {
      clearTimeout(resting);
      answered.clear();
    },
  };
};

export const createLinkedNow = (state: LinkState, heard: Heard) => {
  const { heardVms, vmsChanged, watchVms } = createVms(state);
  const { heardFrom, close: stopReading, ...reading } = createReading(state, heardVms, heard);
  const { nowFor, close: stopTelling, ...telling } = createTelling(state, heard.say);

  return {
    watchVms,
    heardFrom,
    ...reading,
    ...telling,
    vmsChanged: () => {
      vmsChanged();
      telling.sharedChanged();
    },
    nowFor: (url: string) => {
      heardFrom(url);

      return nowFor(url);
    },
    closeNow: () => {
      stopReading();
      stopTelling();
    },
  };
};
