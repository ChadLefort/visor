import type { CacheRetention } from '@earendil-works/pi-ai';
import { DEFAULT_PROMPT_CACHE } from '@visor/shared/settings/settings';
import type { PromptCache } from '@visor/shared/settings/settings';

export const createPromptCache = (initial?: PromptCache) => {
  let current = initial;

  return {
    retention: (): CacheRetention =>
      (current ?? DEFAULT_PROMPT_CACHE) === '5m' ? 'short' : 'long',
    apply: (settings: { promptCache?: PromptCache }) => {
      current = settings.promptCache;
    },
  };
};
