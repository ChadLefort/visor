import { IMAGE_LOGIN, type ModelProvider } from '@visor/shared/setup';
import { Button } from '@visor/ui/controls';
import { Bone, skeleton } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { Check } from 'lucide-react';
import type { FC } from 'react';

import { useModelLogins, useStartModelLogin } from './api';
import { LoginPanel } from './ProviderLogin';
import { ProviderMark } from './ProviderMark';
import '~/web/shared/assets/setup-controls.css';

// Pi labels some sign-ins with the provider's name too, with the sign-in in parentheses.
const signInLabel = ({ name, signIn }: ModelProvider) => {
  if (!signIn) return 'API key';

  if (signIn === name) return 'Your account';

  return /^.+ \((.+)\)$/.exec(signIn)?.[1] ?? signIn;
};

type ImageCardProps = { provider: ModelProvider; busy: boolean; onSignIn: () => void };

const ImageCard: FC<ImageCardProps> = ({ provider, busy, onSignIn }) => (
  <li className="setup-provider" data-signed-in={provider.configured || undefined}>
    <ProviderMark provider={provider} size={24} className="setup-provider-mark" />
    <span className="setup-provider-text">
      <strong>{provider.name}</strong>
      <span>{signInLabel(provider)}</span>
    </span>
    {/* A login whose refresh was revoked still counts as signed in, so it can reconnect. */}
    {provider.configured ? (
      <span className="setup-provider-signed-in">
        <span className="badge badge-accent">
          <Check size={12} strokeWidth={3} aria-hidden="true" /> Signed in
        </span>
        <Button
          className="button button-quiet"
          aria-label={`Reconnect ${provider.name}`}
          isDisabled={busy}
          onPress={onSignIn}
        >
          Reconnect
        </Button>
      </span>
    ) : (
      <Button
        className="button"
        aria-label={`Sign in to ${provider.name}`}
        isDisabled={busy}
        onPress={onSignIn}
      >
        Sign in
      </Button>
    )}
  </li>
);

/** The sign-in behind image generation, apart from the model logins since it runs no models. */
export const ImageSignIn: FC = () => {
  const logins = useModelLogins();
  const start = useStartModelLogin();
  const login = logins.data?.login;
  const provider = logins.data?.providers.find(({ id }) => id === IMAGE_LOGIN);

  if (!provider && !logins.isPending) return null;

  return (
    <fieldset className="settings-section" data-setting-id="models.images">
      <legend>Image generation</legend>
      <p className="settings-section-description">
        Lets agents make images with your ChatGPT subscription when you ask, using its image quota.
        This is separate from signing in to OpenAI for models.
      </p>
      {provider ? (
        <ul className="setup-providers image-sign-in">
          <ImageCard
            provider={provider}
            busy={start.isPending || login?.status === 'waiting'}
            onSignIn={() =>
              start.mutate(
                { provider: provider.id, method: 'oauth' },
                {
                  onError: (error) =>
                    toast.error(`Couldn't start signing in to ${provider.name}`, { error }),
                },
              )
            }
          />
        </ul>
      ) : (
        <ul className="setup-providers image-sign-in" {...skeleton('Loading the image sign-in')}>
          <li className="setup-provider">
            <span className="setup-provider-mark" />
            <span className="setup-provider-text">
              <strong>
                <Bone width="14ch" />
              </strong>
              <span>
                <Bone width="18ch" />
              </span>
            </span>
            <Bone width={82} height="var(--control-height)" className="bone-box" />
          </li>
        </ul>
      )}
      {provider && login?.provider === IMAGE_LOGIN && (
        <LoginPanel login={login} name={provider.name} />
      )}
    </fieldset>
  );
};
