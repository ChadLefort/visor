import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { SHORT_NAME } from '@visor/shared/sharing/network-names';
import type { SharingView } from '@visor/shared/sharing/sharing';

import type { SharingDraft } from './sharing-draft';
import { useNameCheck } from './sharing-hooks';

const NAME_WAIT = 400;

export type NameStatus =
  | { kind: 'invalid' }
  | { kind: 'available' }
  | { kind: 'checking' }
  | { kind: 'unchecked' }
  | { kind: 'taken'; suggestion?: string };

export const useNetworkName = (view: SharingView, draft: SharingDraft) => {
  const name = draft.edits.name ?? view.name;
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

  return {
    name,
    editing: name !== view.name,
    status,
    type: (value: string) => draft.change('name', value.toLowerCase(), view.name),
    use: (suggestion: string) => draft.change('name', suggestion, view.name),
  };
};
