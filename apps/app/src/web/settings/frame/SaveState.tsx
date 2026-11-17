import { type MutationKey, useMutationState } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { Check } from 'lucide-react';
import type { FC } from 'react';

type SaveStateProps = {
  saved: string;
  /** The changes it reports on, like the frame's or Settings' switches. */
  changes: MutationKey;
  /** Which of those changes count, when other pages make them too. */
  only?: (change: unknown) => boolean;
};

/**
 * What a page's header says about its changes under `mutationKey`, or only those `only` keeps:
 * saving, the last failure, or saved.
 */
const useSaveState = (
  mutationKey: MutationKey,
  savedText: string,
  only: (change: unknown) => boolean = () => true,
) => {
  const states = useMutationState({
    filters: { mutationKey, predicate: (mutation) => only(mutation.state.variables) },
    select: (mutation) => mutation.state,
  });

  const last = states.at(-1);

  if (!last) return undefined;

  if (states.some((state) => state.status === 'pending'))
    return { tone: 'saving' as const, text: 'Saving…' };

  if (last.status === 'error')
    return {
      tone: 'error' as const,
      text: `Not saved. ${errorText(last.error)}`,
    };

  return { tone: 'saved' as const, text: savedText };
};

/** Whether the last change saved, beside the page's title. */
export const SaveState: FC<SaveStateProps> = ({ saved, changes, only }) => {
  const state = useSaveState(changes, saved, only);

  return (
    <span className="frame-save-state" role="status" data-tone={state?.tone}>
      {state?.tone === 'saved' && <Check size={15} aria-hidden="true" />}
      {state?.text}
    </span>
  );
};
