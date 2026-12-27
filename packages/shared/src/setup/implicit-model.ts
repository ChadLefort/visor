import type { SettingsValues } from '../settings/settings';
import type { ModelLoginStatus } from './setup';

export const canRunModels = (providers: ModelLoginStatus['providers']) =>
  providers.some(({ defaultModel }) => defaultModel !== undefined);

export const implicitModel = (
  value: Pick<SettingsValues, 'provider' | 'model'>,
  logins?: Pick<ModelLoginStatus, 'providers' | 'piDefault'>,
): Partial<SettingsValues> => {
  const providers = logins?.providers ?? [];
  const first = providers.find((provider) => provider.defaultModel);
  const current = providers.find((provider) => provider.id === value.provider);

  if (value.provider && (!current || current.defaultModel)) return {};

  if (logins?.piDefault) return logins.piDefault;

  if (!first?.defaultModel) return {};

  return { provider: first.id, model: first.defaultModel };
};
