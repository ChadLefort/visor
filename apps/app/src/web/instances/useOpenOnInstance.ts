import { useState } from 'react';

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
