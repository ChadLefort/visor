import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { ClaudePlan } from '@visor/cli-shared/setup/models/ClaudePlan';
import { SignIn } from '@visor/cli-shared/setup/models/SignIn';
import { useLogins, useStartLogin } from '@visor/cli-shared/setup/models/useLogins';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { featuredProviders, providerTile, signsItselfIn } from '@visor/shared/setup/provider-copy';
import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import type { ModelProvider } from '@visor/shared/setup/setup';
import { useState } from 'react';

type LoginPickerProps = { onLeave: () => void };

export const LoginPicker = ({ onLeave }: LoginPickerProps) => {
  const hex = useHex();
  const run = useRun();
  const start = useStartLogin();
  const { data, error } = useLogins();
  const [chosen, setChosen] = useState<ModelProvider>();

  if (chosen && signsItselfIn(chosen)) return <ClaudePlan onLeave={onLeave} />;

  if (chosen) return <SignIn provider={chosen} onLeave={onLeave} />;

  const providers = data?.providers.filter(({ id }) => id !== IMAGE_LOGIN) ?? [];
  const { first, rest } = featuredProviders(providers);

  const item = (provider: ModelProvider): PickerItem => ({
    id: provider.id,
    label: provider.name,
    detail: provider.configured ? 'Signed in' : providerTile(provider),
    mark: (
      <span fg={provider.configured ? hex.success : hex.muted}>
        {provider.configured ? icons.checkmark : icons.plug}
      </span>
    ),
    run: () =>
      run(async () => {
        if (!signsItselfIn(provider)) await start(provider);

        setChosen(provider);
      }),
  });

  return (
    <Picker
      title="Sign in to a model"
      wide
      items={[...first, ...rest].map(item)}
      empty={error ? error.message : 'Reading the providers...'}
      onLeave={onLeave}
    />
  );
};
