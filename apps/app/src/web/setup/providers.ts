import type { SettingsValues } from '@visor/shared/settings';
import type { ModelLoginStatus } from '@visor/shared/setup';

/**
 * With no default model yet, or one from a provider setup offers that isn't signed in, Pi's own
 * default becomes it when that provider is signed in, and otherwise the first provider signed in
 * does, on the model Pi picks for it. A model from elsewhere, like an extension's, stays.
 */
export const implicitModel = (
  value: Pick<SettingsValues, 'provider' | 'model'>,
  logins?: Pick<ModelLoginStatus, 'providers' | 'piDefault'>,
): Partial<SettingsValues> => {
  const providers = logins?.providers ?? [];
  // A provider has a default model while its models run, signed in or from the environment.
  const first = providers.find((provider) => provider.defaultModel);
  const current = providers.find((provider) => provider.id === value.provider);

  if (value.provider && (!current || current.defaultModel)) return {};

  if (logins?.piDefault) return logins.piDefault;

  if (!first?.defaultModel) return {};

  return { provider: first.id, model: first.defaultModel };
};
