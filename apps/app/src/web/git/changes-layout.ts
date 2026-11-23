import { persistedStore } from '@visor/ui/state/persisted';

/** How Changes lists files on this device: grouped in folders, or one row each. */
export const changesLayout = persistedStore<{ layout: 'tree' | 'list' }>({
  key: 'visor:git:changes',
  defaults: { layout: 'tree' },
  accept: (value): value is { layout: 'tree' | 'list' } => {
    const { layout } = (value ?? {}) as { layout?: unknown };

    return layout === 'tree' || layout === 'list';
  },
});
