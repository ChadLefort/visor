import type { ModelProvider } from '@visor/shared/setup';
import { IMAGE_LOGIN } from '@visor/shared/setup';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { ChevronDown } from 'lucide-react';
import { type FC, useState } from 'react';

import { useSignOutModelLogin, useStartModelLogin } from './api';
import { ProviderCard } from './ProviderLogin';

/** The sign-ins setup offers first: a Claude plan, the ChatGPT sign-in with usage, and Copilot. */
const FEATURED_PROVIDERS = ['claude-code', 'openai-codex', 'github-copilot'];

/**
 * The featured providers first, then any other the owner is signed in to, and the rest apart, to
 * show on request. Image generation runs no models, so it has a Settings section of its own.
 */
const splitProviders = (providers: readonly ModelProvider[]) => {
  const models = providers.filter((provider) => provider.id !== IMAGE_LOGIN);
  const rank = (id: string) => FEATURED_PROVIDERS.indexOf(id);

  return {
    shown: [
      ...models
        .filter(({ id }) => rank(id) >= 0)
        .toSorted((first, second) => rank(first.id) - rank(second.id)),
      ...models.filter(({ id, configured }) => rank(id) < 0 && configured),
    ],
    more: models.filter(({ id, configured }) => rank(id) < 0 && !configured),
  };
};

type ProviderListProps = {
  providers: readonly ModelProvider[];
  waiting: boolean;
  /** Shows the featured and signed-in providers, with the rest behind More. */
  featured?: boolean;
  /** Each provider's usage at a glance, by its id. */
  usage?: ReadonlyMap<string, string>;
};

/** Each provider's card, to sign in with its account or an API key, and out again. */
export const ProviderList: FC<ProviderListProps> = ({ providers, waiting, featured, usage }) => {
  const start = useStartModelLogin();
  const signOut = useSignOutModelLogin();
  const [open, setOpen] = useState(false);
  const { shown, more } = splitProviders(providers);
  const listed = featured && !open ? shown : [...shown, ...more];
  const busy = start.isPending || signOut.isPending || waiting;

  return (
    <>
      <ul className="setup-providers">
        {listed.map((provider) => (
          <ProviderCard
            key={provider.id}
            provider={provider}
            busy={busy}
            usage={usage?.get(provider.id)}
            onSignIn={({ id, name, signIn }) =>
              start.mutate(
                { provider: id, method: signIn ? 'oauth' : 'api_key' },
                {
                  onError: (error) =>
                    toast.error(`Couldn't start signing in to ${name}`, { error }),
                },
              )
            }
            onSignOut={({ id, name }) =>
              signOut.mutate(id, {
                onError: (error) => toast.error(`Couldn't sign out of ${name}`, { error }),
              })
            }
          />
        ))}
      </ul>
      {featured && more.length > 0 && (
        <Button
          className="button button-quiet setup-providers-more"
          aria-expanded={open}
          onPress={() => setOpen((current) => !current)}
        >
          <ChevronDown size={16} aria-hidden="true" data-open={open || undefined} />
          {open ? 'Fewer providers' : `More providers (${more.length})`}
        </Button>
      )}
    </>
  );
};
