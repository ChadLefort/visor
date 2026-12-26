import type { SetStateAction } from 'react';
import { createStore, useStore } from 'zustand';

// oxlint-disable-next-line visor/comments -- a box goes away with its pane, and what was typed in it shouldn't
const unsent = createStore<Record<string, string>>()(() => ({}));

export const useUnsentText = (key: string) => {
  const text = useStore(unsent, (texts) => texts[key]) ?? '';

  const setText = (next: SetStateAction<string>) =>
    unsent.setState((texts) => ({
      [key]: typeof next === 'function' ? next(texts[key] ?? '') : next,
    }));

  return [text, setText] as const;
};

export const dropUnsentText = () => unsent.setState({}, true);
