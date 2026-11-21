import {
  type Appearance,
  AppearanceSchema,
  DEFAULT_APPEARANCE,
  parseAppearance,
  resolveTheme,
} from '@visor/shared/appearance/themes';
import { parseRequest } from '@visor/shared/responses';
import { themeTokens } from '@visor/ui/themes/theme-tokens';

import { ownerDoc } from '@/server/database/owner-doc';
import type { FeatureContext } from '@/server/runtime/feature-context';

/** The owner's themes, sidebar layout and message sides, shared by every device and linked instance. */
const appearanceDoc = ownerDoc<Appearance>('durable.appearance', () => DEFAULT_APPEARANCE);

// Checked again, which also copies it so it still reads once the snapshot settles; a theme saved by
// an older version that no longer fits falls back to the default rather than breaking the page.
export const readAppearance = async (store: FeatureContext) =>
  parseAppearance(await appearanceDoc.read(store)) ?? DEFAULT_APPEARANCE;

export const parseAppearanceInput = (input: unknown) =>
  parseRequest(
    AppearanceSchema,
    input,
    'Pick a theme there is, and give custom themes a name and full colors.',
  );

export const saveAppearance = async (options: FeatureContext, appearance: Appearance) => {
  await appearanceDoc.write(options, (doc) => {
    doc.theme = appearance.theme;
    doc.custom = appearance.custom;

    if (appearance.sidebarDensity) doc.sidebarDensity = appearance.sidebarDensity;
    else delete doc.sidebarDensity;

    if (appearance.sidebarWidths) doc.sidebarWidths = appearance.sidebarWidths;
    else delete doc.sidebarWidths;

    if (appearance.messageSides) doc.messageSides = true;
    else delete doc.messageSides;
  });

  return readAppearance(options);
};

/**
 * The owner's appearance with another theme chosen, checked as `POST /appearance` checks it. Only
 * the theme changes, inside the transaction, so a custom theme or sidebar layout another client
 * saved meanwhile stays.
 */
export const chooseTheme = async (options: FeatureContext, theme: string) => {
  await appearanceDoc.write(options, (doc) => {
    parseAppearanceInput({ theme, custom: doc.custom });
    doc.theme = theme;
  });

  return readAppearance(options);
};

/**
 * Calls `changed` after each saved change to the owner's appearance, from any device, a linked
 * instance or the app's menu: a theme chosen, a custom theme edited or the sidebar resized. Callers
 * read the appearance again and compare what they use. Returns what stops watching.
 */
export const watchAppearance = appearanceDoc.watch;

/** The Shiki theme the owner's Visor theme highlights code with. */
export const readSyntaxTheme = async (store: FeatureContext) =>
  resolveTheme(await readAppearance(store)).syntax;

/**
 * The active theme with every color and shadow it draws as a concrete hex or `rgba()` value, for
 * what can't run the app's CSS: the wall frame, and the voice satellite's light ring.
 */
export const readActiveTheme = async (store: FeatureContext) => {
  const theme = resolveTheme(await readAppearance(store));

  return { id: theme.id, name: theme.name, scheme: theme.scheme, tokens: themeTokens(theme) };
};
