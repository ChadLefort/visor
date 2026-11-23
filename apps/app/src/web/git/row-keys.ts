import { useVimPreference } from '@visor/ui/vim/preference';
import type { KeyboardEvent } from 'react';

const MOVES: Record<string, string> = { j: 'ArrowDown', k: 'ArrowUp' };

/**
 * In Code, Vim leaves a scope view's keys to the view, so Git's lists take `j` and `k` here as
 * their arrows. Elsewhere Vim's own navigation moves through their rows.
 */
export const useRowKeys = () => {
  const vim = useVimPreference();

  return (event: KeyboardEvent<HTMLElement>) => {
    const key = MOVES[event.key];
    const { target } = event;

    if (!vim || !key || event.ctrlKey || event.metaKey || event.altKey) return;

    if (!(target instanceof HTMLElement) || !target.closest('[data-vim-scope]')) return;

    if (!target.closest('[role="grid"], [role="treegrid"], [role="tree"]')) return;

    event.preventDefault();
    target.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key, bubbles: true }));
  };
};
