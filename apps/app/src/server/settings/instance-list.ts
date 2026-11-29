import type { InstanceList } from '@visor/shared/instances';
import type { SettingsValues } from '@visor/shared/settings';

import type { SettingsRepository } from './repository';

/** The list, and a tag that changes with it, which an asker sends back to hear of the next change. */
export type TaggedInstanceList = { list: InstanceList; tag: string };

const tagged = ({
  instanceName,
  instanceColor,
  instanceIcon,
  instances,
}: SettingsValues): TaggedInstanceList => {
  const list = {
    ...(instanceName ? { name: instanceName } : {}),
    ...(instanceColor ? { color: instanceColor } : {}),
    ...(instanceIcon ? { icon: instanceIcon } : {}),
    instances: instances ?? [],
  };

  return { list, tag: Bun.hash(JSON.stringify(list)).toString(36) };
};

/**
 * The instances the switchers and the Mac app's window list, as Settings keeps them: linking saves
 * the others there as instances join and leave, and the owner can edit them. Only a save that
 * changed the list reaches the listeners.
 */
export const createInstanceList = (settings: Pick<SettingsRepository, 'read' | 'watch'>) => {
  const listeners = new Set<(changed: TaggedInstanceList) => void>();
  const read = async () => tagged((await settings.read()).settings);

  let heard = read().then(
    ({ tag }) => tag,
    () => undefined,
  );

  settings.watch((values) => {
    const changed = tagged(values);

    heard = heard.then((tag) => {
      if (tag !== changed.tag) for (const listener of listeners) listener(changed);

      return changed.tag;
    });
  });

  const watch = (listener: (changed: TaggedInstanceList) => void) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  };

  return {
    watch,
    /** The list once its tag is other than `tag`, or as it stands when `signal` aborts. */
    next: (tag: string | undefined, signal: AbortSignal) =>
      new Promise<TaggedInstanceList>((resolve, reject) => {
        const finish = (answer: TaggedInstanceList) => {
          unwatch();
          signal.removeEventListener('abort', ended);
          resolve(answer);
        };

        const unwatch = watch(finish);
        const ended = () => void read().then(finish, reject);

        signal.addEventListener('abort', ended, { once: true });
        void read().then((current) => {
          if (current.tag !== tag || signal.aborted) finish(current);
        }, reject);
      }),
  };
};
