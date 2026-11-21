import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { SHORT_NAME } from '@visor/shared/network-names';
import type { SharingView } from '@visor/shared/sharing';
import { toast } from '@visor/ui/toast';
import { useState } from 'react';

import { useNameCheck, useSetNetworkName } from './sharing-hooks';

const NAME_WAIT = 400;

export type NameStatus =
  | { kind: 'invalid' }
  | { kind: 'available' }
  | { kind: 'checking' }
  | { kind: 'unchecked' }
  | { kind: 'taken'; suggestion?: string };

/**
 * The network name as the owner edits it: checked on the network once they pause typing, and saved
 * only when it's free. A taken one stays a draft.
 */
export const useNetworkName = (view: SharingView) => {
  const [draft, setDraft] = useState<string>();
  const rename = useSetNetworkName();
  const name = draft ?? view.name;
  const [settled] = useDebouncedValue(name, { wait: NAME_WAIT });
  const check = useNameCheck(settled, view.name);

  const status = ((): NameStatus => {
    if (!SHORT_NAME.test(name)) return { kind: 'invalid' };

    if (check.data?.available && settled === name) return { kind: 'available' };

    if (settled !== name || check.isFetching) return { kind: 'checking' };

    if (check.error) return { kind: 'unchecked' };

    const suggestion = check.data?.suggestion;

    return { kind: 'taken', ...(suggestion ? { suggestion } : {}) };
  })();

  const save = (next: string) => {
    setDraft(next);

    if (next === view.name || !SHORT_NAME.test(next)) return;

    rename.mutate(
      { name: next },
      {
        onSuccess: () => setDraft(undefined),
        onError: (error) => toast.error(`Couldn't change the network name`, { error }),
      },
    );
  };

  return {
    name,
    editing: name !== view.name,
    status,
    pending: rename.isPending,
    type: (value: string) => setDraft(value.toLowerCase()),
    /** Saves what's typed if the network said it's free. */
    commit: () => (status.kind === 'available' ? save(name) : setDraft(name)),
    /** Saves the free name the check offered. */
    use: save,
  };
};
