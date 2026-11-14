import { useState } from 'react';

/**
 * Opens something on another linked instance, and keeps the name of one that didn't answer, so the
 * place it was opened from can say so with `InstanceUnanswered`. `otherwise` runs when it didn't,
 * like opening this instance's own side of it instead.
 */
export const useOpenOnInstance = () => {
  const [opening, setOpening] = useState(false);
  const [unanswered, setUnanswered] = useState<string>();

  const open = async (name: string, go: () => Promise<boolean>, otherwise?: () => void) => {
    setOpening(true);
    setUnanswered(undefined);

    const answered = await go().catch(() => false);

    setOpening(false);

    if (answered) return;

    setUnanswered(name);
    otherwise?.();
  };

  return { opening, unanswered, open };
};
