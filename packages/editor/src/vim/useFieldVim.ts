import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { fieldVim, FieldVimHost } from './field';

type FieldVim = ReturnType<typeof fieldVim>;

export type FieldVimMode = Parameters<FieldVimHost['mode']>[0];

type FieldKeys = FieldVimHost['keys'];

// Vim waits until it's on, out of the first page load.
const loadFieldVim = () => import('./field');

// The box's keys as they are when pressed, so its actions can change after Vim loads.
const latestKeys = (keys: RefObject<FieldKeys>) =>
  Object.fromEntries(Object.keys(keys.current).map((name) => [name, () => keys.current[name]?.()]));

/**
 * Vim for a box that isn't a file, the file editor's own, loaded once it's on. It starts in insert
 * mode, and returns the mode and what's half typed for the box and the leader keys. `keys` are
 * normal mode's keys the box takes for itself, by Vim's names like <CR>.
 */
export const useFieldVim = (enabled: boolean, keys: FieldKeys) => {
  const [mode, setMode] = useState<FieldVimMode>('insert');
  const [pending, setPending] = useState('');
  const [vim, setVim] = useState<FieldVim>();
  const latest = useRef(keys);

  useLayoutEffect(() => {
    latest.current = keys;
  });

  useEffect(() => {
    if (!enabled || vim) return;

    let cancelled = false;

    loadFieldVim()
      .then((module) => {
        if (cancelled) return;

        setVim(module.fieldVim({ mode: setMode, pending: setPending, keys: latestKeys(latest) }));
      })
      // An app update can take the old chunk away, and the box works without Vim until a reload.
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [enabled, vim]);

  return {
    mode: enabled ? mode : undefined,
    pending: enabled ? pending : '',
    extension: enabled ? vim?.extension : undefined,
    /** Back to typing where the cursor is. */
    insert: () => {
      if (enabled) vim?.insert();
    },
  };
};
