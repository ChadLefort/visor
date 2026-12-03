import type { CacheRetention } from '@earendil-works/pi-ai';
import type { PromptCache } from '@visor/shared/settings/settings';

/** The cache length Settings picked, read on every model request so a change applies next turn. */
export const createPromptCache = (initial?: PromptCache) => {
  let current = initial;

  return {
    retention: (): CacheRetention => (current === '5m' ? 'short' : 'long'),
    apply: (settings: { promptCache?: PromptCache }) => {
      current = settings.promptCache;
    },
  };
};
