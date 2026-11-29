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

/**
 * The owner's appearance with another theme chosen, checked as `POST /appearance` checks it. Only
 * the theme changes, in the same step as reading it, so a custom theme or sidebar layout another
 * client saved meanwhile stays.
 */
export const chooseTheme = (store: AppearanceStore, theme: string) =>
  store.update((current) => {
    parseAppearanceInput({ theme, custom: current.custom });

    return { ...current, theme };
  });

export const readSyntaxTheme = async (store: Pick<AppearanceStore, 'read'>) =>
  resolveTheme(await store.read()).syntax;

/**
 * The active theme with every color and shadow it draws as a concrete hex or `rgba()` value, for
 * what can't run the app's CSS: the wall frame, and the voice satellite's light ring.
 */
export const readActiveTheme = async (store: Pick<AppearanceStore, 'read'>) => {
  const theme = resolveTheme(await store.read());

  return { id: theme.id, name: theme.name, scheme: theme.scheme, tokens: themeTokens(theme) };
};
