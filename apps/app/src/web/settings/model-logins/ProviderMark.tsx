import { IMAGE_LOGIN, type ModelProvider } from '@visor/shared/setup';
import { hasProviderMark, ProviderIcon } from '@visor/ui/BrandIcons';
import type { FC } from 'react';

type ProviderMarkProps = { provider: ModelProvider; size: number; className: string };

/** A provider's brand mark, or its first letter without one. */
export const ProviderMark: FC<ProviderMarkProps> = ({ provider, size, className }) => {
  // The image sign-in is ChatGPT's, so it wears OpenAI's mark.
  const mark = provider.id === IMAGE_LOGIN ? 'openai' : provider.id;

  return (
    <span className={className} data-provider={provider.id} aria-hidden="true">
      {hasProviderMark(mark) ? (
        <ProviderIcon provider={mark} size={size} colored={false} />
      ) : (
        provider.name.slice(0, 1)
      )}
    </span>
  );
};
