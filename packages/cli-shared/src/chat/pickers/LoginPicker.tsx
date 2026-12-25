import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { useReadAgain } from '@visor/cli-shared/setup/flow/settings';
import { ClaudePlan } from '@visor/cli-shared/setup/models/ClaudePlan';
import { SignIn } from '@visor/cli-shared/setup/models/SignIn';
import { useLogins, useStartLogin } from '@visor/cli-shared/setup/models/useLogins';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import {
  CLAUDE_CODE,
  CLAUDE_PLAN,
  featuredProviders,
  providerTile,
} from '@visor/shared/setup/provider-copy';
import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import type { ModelProvider } from '@visor/shared/setup/setup';
import { useState } from 'react';

type LoginPickerProps = { onLeave: () => void };

export const LoginPicker = ({ onLeave }: LoginPickerProps) => {
  const hex = useHex();
  const run = useRun();
  const start = useStartLogin();
  const readAgain = useReadAgain();
  const { data, error } = useLogins();
  const [chosen, setChosen] = useState<ModelProvider | typeof CLAUDE_CODE>();

  if (chosen === CLAUDE_CODE) {
    return (
      <ClaudePlan
        onCheck={() =>
          readAgain(API_PATHS.setupModels, API_PATHS.availableModels, API_PATHS.chatAgent)
        }
        onLeave={onLeave}
      />
    );
  }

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
        await start(provider);
        setChosen(provider);
      }),
  });

  const plan: PickerItem = {
    id: CLAUDE_CODE,
    label: CLAUDE_PLAN.title,
    detail: 'with Claude Code',
    mark: <span fg={hex.muted}>{icons.claude}</span>,
    run: () => setChosen(CLAUDE_CODE),
  };

  const listsClaude = !data || providers.some(({ id }) => id === CLAUDE_CODE);

  return (
    <Picker
      title="Sign in to a model"
      wide
      items={[...(listsClaude ? [] : [plan]), ...[...first, ...rest].map(item)]}
      empty={error ? error.message : 'Reading the providers...'}
      onLeave={onLeave}
    />
  );
};
