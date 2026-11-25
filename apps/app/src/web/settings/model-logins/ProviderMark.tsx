import { IMAGE_LOGIN, type ModelProvider } from '@visor/shared/setup';
import { hasProviderMark, providerColor, ProviderIcon } from '@visor/ui/BrandIcons';
import type { CSSProperties, FC } from 'react';

type ProviderMarkProps = { provider: ModelProvider; size: number; className: string };

/** A provider's brand mark, or its first letter without one. */
export const ProviderMark: FC<ProviderMarkProps> = ({ provider, size, className }) => {
  // The image sign-in is ChatGPT's, so it wears OpenAI's mark.
  const mark = provider.id === IMAGE_LOGIN ? 'openai' : provider.id;
  const color = providerColor(mark);

  return (
    <span
      className={className}
      data-provider={provider.id}
      data-branded={color ? '' : undefined}
      style={color ? ({ '--brand': color } as CSSProperties) : undefined}
      aria-hidden="true"
    >
      {hasProviderMark(mark) ? (
        <ProviderIcon provider={mark} size={size} />
      ) : (
        provider.name.slice(0, 1)
      )}
    </span>
  );
};
