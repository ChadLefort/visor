import { cssVars } from '@visor/shared/appearance/css-vars';
import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import type { ModelProvider } from '@visor/shared/setup/setup';
import { providerColor, ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { hasProviderMark } from '@visor/ui/marks/provider-marks';
import type { FC } from 'react';

type ProviderMarkProps = { provider: ModelProvider; size: number; className: string };

export const ProviderMark: FC<ProviderMarkProps> = ({ provider, size, className }) => {
  // The image sign-in is ChatGPT's, so it wears OpenAI's mark.
  const mark = provider.id === IMAGE_LOGIN ? 'openai' : provider.id;
  const color = providerColor(mark);

  return (
    <span
      className={className}
      data-provider={provider.id}
      data-branded={color ? '' : undefined}
      style={color ? cssVars({ '--brand': color }) : undefined}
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
