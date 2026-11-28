import type { Theme } from '@visor/shared/appearance/themes';

import { concreteTokens, defaultVariables } from './tokens';

import base from '../assets/styles/base.css' with { type: 'text' };
import defaults from '../assets/styles/tokens.css' with { type: 'text' };

let variables: Map<string, string> | undefined;

// Bun reads these as text, and so does the app's Vite build (textImports); the ambient `*.css` module
// type doesn't know that.
const text = (stylesheet: unknown) => String(stylesheet);

/**
 * A theme's colors and shadows as concrete values, for a page that can't run the app's CSS, like
 * the wall frame's. Read from the stylesheets the app itself draws with.
 */
export const themeTokens = (theme: Theme) => {
  variables ??= defaultVariables([text(base), text(defaults)]);

  return concreteTokens(theme, variables);
};
