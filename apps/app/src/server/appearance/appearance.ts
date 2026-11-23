import { defineDoc } from '@earendil-works/pi-durable';
import {
  type Appearance,
  AppearanceSchema,
  DEFAULT_APPEARANCE,
  parseAppearance,
  resolveTheme,
} from '@visor/shared/appearance/themes';
import { parseRequest } from '@visor/shared/responses';
import { themeTokens } from '@visor/ui/themes/theme-tokens';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { SettingsRepository } from '@/server/settings/repository';

/** The owner's themes, sidebar layout and message sides, kept in config.json. */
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

/** The Shiki theme the owner's Visor theme highlights code with. */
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

// Where the appearance lived before config.json held it.
const RetiredAppearanceDoc = defineDoc<Appearance>({
  kind: 'durable.appearance',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => DEFAULT_APPEARANCE,
});

/**
 * Moves an appearance the profile's documents still hold into config.json, once, then drops the
 * document. A file that already has one, like a stowed file from another machine, keeps its own.
 */
export const moveAppearanceToFile = async (
  { harness, root, context }: FeatureContext,
  store: AppearanceStore,
) => {
  const conversation = root();
  const saved = await harness().snapshot(RetiredAppearanceDoc, conversation.id, context);

  if (!saved || !(await store.adopt(parseAppearance(saved) ?? DEFAULT_APPEARANCE))) return;

  await conversation.commit((tx) => tx.retireDoc(RetiredAppearanceDoc, conversation.id), context);
};
