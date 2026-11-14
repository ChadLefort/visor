import { Check } from 'lucide-react';
import type { FC } from 'react';

import { useFrameSaveState } from './frame-save';

/** Whether the last change saved, beside the page's title. */
export const SaveState: FC<{ saved: string }> = ({ saved }) => {
  const state = useFrameSaveState(saved);

  return (
    <span className="frame-save-state" role="status" data-tone={state?.tone}>
      {state?.tone === 'saved' && <Check size={15} aria-hidden="true" />}
      {state?.text}
    </span>
  );
};
