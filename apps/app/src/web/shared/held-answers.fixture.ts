import { expect } from 'bun:test';

import { waitFor } from '@testing-library/react';
import { toastViews } from '@visor/ui/toasts/toast';

type Outcome = 'ok' | 'fail';

export const heldAnswers = () => {
  const held: { label: string; settle: (outcome: Outcome) => void }[] = [];

  const hold = (label: string) =>
    new Promise<Outcome>((settle) => {
      held.push({ label, settle });
    });

  const answer = async (label: string, outcome: Outcome = 'ok') => {
    await waitFor(() => expect(held.map((entry) => entry.label)).toContain(label));

    const [entry] = held.splice(
      held.findIndex((item) => item.label === label),
      1,
    );

    entry?.settle(outcome);
  };

  return { held, hold, answer };
};

export const refused = (title: string, detail: string) =>
  waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({ kind: 'error', title, detail }),
    ),
  );
