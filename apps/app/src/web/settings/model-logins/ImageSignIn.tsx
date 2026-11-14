import { IMAGE_LOGIN } from '@visor/shared/setup';
import { toast } from '@visor/ui/toast';
import type { FC } from 'react';

import { useModelLogins, useStartModelLogin } from './api';
import { LoginPanel, ProviderCard } from './ProviderLogin';
import '@/web/shared/assets/setup-controls.css';

/** The sign-in behind image generation, apart from the model logins since it runs no models. */
export const ImageSignIn: FC = () => {
  const logins = useModelLogins();
  const start = useStartModelLogin();
  const login = logins.data?.login;
  const provider = logins.data?.providers.find(({ id }) => id === IMAGE_LOGIN);

  if (!provider) return null;

  return (
    <fieldset className="settings-section" data-setting-id="models.images">
      <legend>Image generation</legend>
      <p className="settings-section-description">
        Lets agents make images with your ChatGPT subscription when you ask, using its image quota.
        This is separate from signing in to OpenAI for models.
      </p>
      <ul className="setup-providers image-sign-in">
        <ProviderCard
          provider={provider}
          busy={start.isPending || login?.status === 'waiting'}
          onSignIn={({ id }) =>
            start.mutate(
              { provider: id, method: 'oauth' },
              {
                onError: (error) =>
                  toast.error(`Couldn't start signing in to ${provider.name}`, { error }),
              },
            )
          }
        />
      </ul>
      {login?.provider === IMAGE_LOGIN && <LoginPanel login={login} name={provider.name} />}
    </fieldset>
  );
};
