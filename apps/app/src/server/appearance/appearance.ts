import { AppearanceSchema, resolveTheme } from '@visor/shared/appearance/themes';
import { parseRequest } from '@visor/shared/responses';
import { themeTokens } from '@visor/ui/themes/theme-tokens';

import type { SettingsRepository } from '~/server/settings/repository';

type AppearanceStore = SettingsRepository['appearance'];

export const parseAppearanceInput = (input: unknown) =>
  parseRequest(
    AppearanceSchema,
    input,
    'Pick a theme there is, and give custom themes a name and full colors.',
  );

export const chooseTheme = (store: AppearanceStore, theme: string) =>
  store.update((current) => {
    parseAppearanceInput({ theme, custom: current.custom });

    return { ...current, theme };
  });

export const readSyntaxTheme = async (store: Pick<AppearanceStore, 'read'>) =>
  resolveTheme(await store.read()).syntax;

export const readActiveTheme = async (store: Pick<AppearanceStore, 'read'>) => {
  const theme = resolveTheme(await store.read());

  return { id: theme.id, name: theme.name, scheme: theme.scheme, tokens: themeTokens(theme) };
};
