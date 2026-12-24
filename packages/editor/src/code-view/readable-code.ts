import type { Theme as CodeTheme, ThemeSyntaxSettings } from '@pierre/highlights';
import { codeSurfaces } from '@visor/shared/appearance/code-surfaces';
import {
  autoTheme,
  BUILT_IN_THEMES,
  contrast,
  mixHex,
  nudgeColor,
  READABLE_CONTRAST,
  SYNTAX_THEMES,
} from '@visor/shared/appearance/themes';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';

const CODE_CONTRAST = READABLE_CONTRAST + 0.25;
const STEP = 0.01;

const QUIET_SCOPE = /^(?:comment|hint|predictive)\b/;

const codeThemeSurfaces = (syntax: SyntaxTheme) => {
  const scheme = SYNTAX_THEMES.find(([id]) => id === syntax)?.[2] ?? 'dark';
  const theme = BUILT_IN_THEMES.find((item) => item.syntax === syntax) ?? autoTheme(scheme);

  return { scheme, surfaces: codeSurfaces(theme) };
};

const drawnOn = (color: string, surface: string) =>
  mixHex(surface, color.slice(0, 7), Number.parseInt(color.slice(7) || 'ff', 16) / 255);

/**
 * A syntax theme whose colors read on every background Visor draws code on. A color that doesn't
 * is nudged as the palette's text colors are, code a little further than comments so they stay
 * the quieter of the two. It runs once for each theme.
 */
export const readableCodeTheme = (syntax: SyntaxTheme, theme: CodeTheme): CodeTheme => {
  const { scheme, surfaces } = codeThemeSurfaces(syntax);
  const drawn = Object.values(surfaces);

  const readable = (color: string, floor = CODE_CONTRAST) =>
    drawn.every((surface) => contrast(drawnOn(color, surface), surface) >= READABLE_CONTRAST)
      ? color
      : nudgeColor(drawnOn(color, surfaces.panel), { scheme, surfaces: drawn, floor, step: STEP });

  const scopes = Object.entries(theme.style.syntax ?? {}).map(([scope, set]) => {
    const floor = QUIET_SCOPE.test(scope) ? READABLE_CONTRAST : CODE_CONTRAST;

    if (typeof set === 'string') return [scope, readable(set, floor)] as const;

    return [scope, set.color ? { ...set, color: readable(set.color, floor) } : set] as const;
  });

  const foreground = theme.style['editor.foreground'] ?? theme.style.text;

  return {
    ...theme,
    style: {
      ...theme.style,
      ...(foreground ? { 'editor.foreground': readable(foreground) } : {}),
      syntax: Object.fromEntries<string | ThemeSyntaxSettings>(scopes),
    },
  };
};
