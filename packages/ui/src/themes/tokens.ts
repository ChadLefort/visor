// A theme's design tokens worked out to the values it draws: the variables `themeCss` sets over the
// defaults in base.css and tokens.css, with aliases followed and `color-mix()` mixed. The design
// system's tokens.json and the server's frame theme both read them from here.
import { channels, mixHex, type Theme } from '@visor/shared/appearance/themes';

import { themeCss } from './css';

type Rule = { prelude: string; body?: string; text: string };

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** A stylesheet's top-level rules and statements, each with the comments above it. */
export const cssRules = (css: string) => {
  const result: Rule[] = [];
  let start = 0;
  let open = 0;
  let depth = 0;

  // An unclosed comment or string runs to the end, as it does for a browser.
  const skipTo = (end: number) => (end < 0 ? css.length : end);

  for (let index = 0; index < css.length; index++) {
    const char = css[index];

    if (css.startsWith('/*', index)) {
      index = skipTo(css.indexOf('*/', index + 2)) + 1;
    } else if (char === "'" || char === '"') {
      index = skipTo(css.indexOf(char, index + 1));
    } else if (char === '{' && depth++ === 0) {
      open = index;
    } else if ((char === '}' && --depth === 0) || (char === ';' && depth === 0)) {
      const block = char === '}';

      result.push({
        prelude: stripComments(css.slice(start, block ? open : index)).trim(),
        body: block ? css.slice(open + 1, index) : undefined,
        text: css.slice(start, index + 1).trim(),
      });
      start = index + 1;
    }
  }

  return result;
};

/** A rule body's declarations, each with the comments above it and without its semicolon. */
export const cssDeclarations = (body: string) =>
  cssRules(`${body};`)
    .map(({ text }) => text.replace(/;$/, ''))
    .filter((text) => stripComments(text).trim());

export const cssProperty = (declaration: string) => {
  const [name = '', ...value] = stripComments(declaration).split(':');

  return [name.trim(), value.join(':').trim()] as const;
};

/** Everything a stylesheet's top-level `:root` rules declare. */
export const rootDeclarations = (css: string) =>
  new Map(
    cssRules(css)
      .filter(({ prelude }) => prelude === ':root')
      .flatMap(({ body = '' }) => cssDeclarations(body).map(cssProperty)),
  );

/** The custom properties among declarations, without their leading dashes. */
export const cssVariables = (declared: Map<string, string>) =>
  new Map(
    [...declared]
      .filter(([name]) => name.startsWith('--'))
      .map(([name, value]) => [name.slice(2), value]),
  );

/** The variables base.css and tokens.css set before any theme, from their text. */
export const defaultVariables = (stylesheets: readonly string[]) =>
  new Map(stylesheets.flatMap((css) => [...cssVariables(rootDeclarations(css))]));

const ALIAS = /^var\(--([\w-]+)\)$/;
const MIX = /^color-mix\(in srgb, (.+)\)$/;

const operand = (text: string) => {
  const [, color = '', share] = /^(.+?)(?: (\d+)%)?$/.exec(text.trim()) ?? [];

  return { color, share: share === undefined ? undefined : Number(share) / 100 };
};

export type ThemeVariables = { theme: Theme; variables: Map<string, string> };

/** What a theme draws: `themeCss`'s variables over the defaults. */
export const themeVariables = (theme: Theme, defaults: Map<string, string>): ThemeVariables => {
  const [, body = ''] = /^:root\{(.*)\}$/.exec(themeCss(theme)) ?? [];

  return {
    theme,
    variables: new Map([
      ...defaults,
      ...cssVariables(new Map(cssDeclarations(body).map(cssProperty))),
    ]),
  };
};

/** A variable as it's written, after the theme. */
export const rawToken = ({ variables }: ThemeVariables, name: string) => {
  const value = variables.get(name);

  if (value === undefined) throw new Error(`No --${name} in the theme or tokens.css`);

  return value;
};

/** A variable as a token value: an alias stays an alias, `{name}`, and a `color-mix()` is mixed. */
export const tokenValue = (palette: ThemeVariables, name: string): string => {
  const value = rawToken(palette, name);
  const alias = ALIAS.exec(value)?.[1];
  const mix = MIX.exec(value)?.[1];

  if (alias) return `{${alias}}`;

  if (!mix) return value;

  const [first, second] = mix.split(', ').map(operand);

  if (!first || !second) throw new Error(`Can't read --${name}: ${value}`);

  const share = first.share ?? 1 - (second.share ?? 0.5);

  if (second.color === 'transparent') {
    return `rgba(${channels(colorOf(palette, first.color)).join(', ')}, ${share})`;
  }

  return mixHex(colorOf(palette, first.color), colorOf(palette, second.color), 1 - share);
};

/** A color reference as the value it draws, following aliases. */
export const colorOf = (palette: ThemeVariables, reference: string): string => {
  const name = ALIAS.exec(reference)?.[1];

  if (!name) return reference;

  const value = tokenValue(palette, name);

  return value.startsWith('{') ? colorOf(palette, `var(--${value.slice(1, -1)})`) : value;
};

/** A variable's drawn color, following aliases and mixes. */
export const drawnToken = (palette: ThemeVariables, name: string) =>
  colorOf(palette, `var(--${name})`);

const HEX = /#([0-9a-f]{3,8})\b/gi;
const COLOR = /^(?:#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, [\d.]+\))$/i;
// A shadow: lengths and one color, like `0 8px 24px rgba(0, 0, 0, 0.4)`.
const SHADOW = /^(?:-?\d+(?:px)? ){2,4}rgba\(\d+, \d+, \d+, [\d.]+\)$/;

// `#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa` as `#rrggbb`, or `rgba()` when they hold alpha, for
// browsers that draw neither short nor alpha hex.
const plainHex = (css: string) =>
  css.replace(HEX, (match, digits: string) => {
    if (![3, 4, 6, 8].includes(digits.length)) return match;

    const full = digits.length < 6 ? [...digits].map((digit) => digit + digit).join('') : digits;
    const color = `#${full.slice(0, 6).toLowerCase()}`;

    if (full.length === 6) return color;

    const alpha = Math.round((parseInt(full.slice(6), 16) / 255) * 1000) / 1000;

    return `rgba(${channels(color).join(', ')}, ${alpha})`;
  });

/**
 * Every color and shadow a theme draws, by variable name without dashes, as concrete `#rrggbb`
 * or `rgba()` values: surfaces, text, accents, the `*-soft` and `*-border` tints, on-accent, the
 * stage colors and the shadows. Nothing in them needs `var()` or `color-mix()`.
 */
export const concreteTokens = (theme: Theme, defaults: Map<string, string>) => {
  const palette = themeVariables(theme, defaults);
  const tokens: Record<string, string> = {};

  for (const name of palette.variables.keys()) {
    let value: string;

    try {
      value = plainHex(drawnToken(palette, name));
    } catch {
      // A variable that isn't a color, like a blur or an env() inset, has nothing to draw here.
      continue;
    }

    if (COLOR.test(value) || SHADOW.test(value)) tokens[name] = value;
  }

  return tokens;
};
