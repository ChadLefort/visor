import {
  createContext,
  type FormEvent,
  use,
  useEffect,
  useEffectEvent,
  useId,
  useState,
} from 'react';

import type { SectionProps } from './sections';

type SettingsDraftValue = { props: SectionProps; submit: (event?: FormEvent) => Promise<void> };

/** The settings being edited, which every section's page shares until it's saved or discarded. */
export const SettingsDraftContext = createContext<SettingsDraftValue | undefined>(undefined);

type Hold = (id: string, on: boolean, keptInPage: boolean) => void;

export const PageHoldContext = createContext<Hold>(() => undefined);

/**
 * The parts of the page with edits outside the draft, like a theme or a workflow being edited, by
 * id, each saying whether a move within the page keeps its edit.
 */
export const usePageHolds = () => {
  const [holds, setHolds] = useState<ReadonlyMap<string, boolean>>(new Map());

  const hold: Hold = (id, on, keptInPage) =>
    setHolds((previous) => {
      if (on ? previous.get(id) === keptInPage : !previous.has(id)) return previous;

      const next = new Map(previous);

      if (on) next.set(id, keptInPage);
      else next.delete(id);

      return next;
    });

  return {
    held: holds.size > 0,
    keptInPage: [...holds.values()].every(Boolean),
    hold,
    clear: () => setHolds(new Map()),
  };
};

/**
 * Holds the page while it has edits outside the draft, so leaving it asks first, until it's told
 * otherwise or unmounts. `keptInPage` says the page keeps the edit through a move within it, like
 * opening another of its files, so only leaving the page asks.
 */
export const usePageHold = (keptInPage = false) => {
  const hold = use(PageHoldContext);
  const id = useId();
  const release = useEffectEvent(() => hold(id, false, keptInPage));

  useEffect(() => () => release(), []);

  return (on: boolean) => hold(id, on, keptInPage);
};
