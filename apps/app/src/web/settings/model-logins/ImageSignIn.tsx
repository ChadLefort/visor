import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import type { ModelProvider } from '@visor/shared/setup/setup';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { toast } from '@visor/ui/toasts/toast';
import { Check } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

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
  <li className="provider-tile">
    <ProviderMark provider={provider} size={22} className="provider-mark" />
    <span className="provider-text">
      <strong>{provider.name}</strong>
      <span>{signInLabel(provider)}</span>
    </span>
    {/* A login whose refresh was revoked still counts as signed in, so it can reconnect. */}
    {provider.configured ? (
      <span className="image-sign-in-state">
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
        Uses your ChatGPT plan&apos;s image quota, separate from your OpenAI model sign-in.
      </p>
      {provider ? (
        <ul className="provider-tiles image-sign-in">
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
        <ul className="provider-tiles image-sign-in" {...skeleton('Loading the image sign-in')}>
          <li className="provider-tile">
            <span className="provider-mark" />
            <span className="provider-text">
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
