import { channels, mixHex } from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';

import { themeCss } from './css';

type Rule = { prelude: string; body?: string; text: string };

const stripComments = (css: string) => css.replaceAll(/\/\*[\s\S]*?\*\//g, '');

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

export const cssDeclarations = (body: string) =>
  cssRules(`${body};`)
    .map(({ text }) => text.replace(/;$/, ''))
    .filter((text) => stripComments(text).trim());

export const cssProperty = (declaration: string) => {
  const [name = '', ...value] = stripComments(declaration).split(':');

  return [name.trim(), value.join(':').trim()] as const;
};

export const rootDeclarations = (css: string) =>
  new Map(
    cssRules(css)
      .filter(({ prelude }) => prelude === ':root')
      .flatMap(({ body = '' }) => cssDeclarations(body).map(cssProperty)),
  );

export const cssVariables = (declared: Map<string, string>) =>
  new Map(
    [...declared]
      .filter(([name]) => name.startsWith('--'))
      .map(([name, value]) => [name.slice(2), value]),
  );

export const defaultVariables = (stylesheets: readonly string[]) =>
  new Map(stylesheets.flatMap((css) => [...cssVariables(rootDeclarations(css))]));

const ALIAS = /^var\(--([\w-]+)\)$/;
const MIX = /^color-mix\(in srgb, (.+)\)$/;

const operand = (text: string) => {
  const [, color = '', share] = /^(.+?)(?: (\d+)%)?$/.exec(text.trim()) ?? [];

  return { color, share: share === undefined ? undefined : Number(share) / 100 };
};

export type ThemeVariables = { theme: Theme; variables: Map<string, string> };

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

export const rawToken = ({ variables }: ThemeVariables, name: string) => {
  const value = variables.get(name);

  if (value === undefined) throw new Error(`No --${name} in the theme or tokens.css`);

  return value;
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const mixedColor = (palette: ThemeVariables, name: string, reference: string) => {
  const color = colorOf(palette, reference);

  if (!HEX_COLOR.test(color)) throw new Error(`Can't mix --${name}: ${reference} is ${color}`);

  return color;
};

export const tokenValue = (palette: ThemeVariables, name: string): string => {
  const value = rawToken(palette, name);
  const alias = ALIAS.exec(value)?.[1];
  const mix = MIX.exec(value)?.[1];

  if (alias) return `{${alias}}`;

  if (!mix && value.startsWith('color-mix(')) throw new Error(`Can't read --${name}: ${value}`);

  if (!mix) return value;

  const [first, second] = mix.split(', ').map(operand);

  if (!first || !second) throw new Error(`Can't read --${name}: ${value}`);

  const share = first.share ?? 1 - (second.share ?? 0.5);

  if (second.color === 'transparent') {
    return `rgba(${channels(mixedColor(palette, name, first.color)).join(', ')}, ${share})`;
  }

  return mixHex(
    mixedColor(palette, name, first.color),
    mixedColor(palette, name, second.color),
    1 - share,
  );
};

export const colorOf = (palette: ThemeVariables, reference: string): string => {
  const name = ALIAS.exec(reference)?.[1];

  if (!name) return reference;

  const value = tokenValue(palette, name);

  return value.startsWith('{') ? colorOf(palette, `var(--${value.slice(1, -1)})`) : value;
};

export const drawnToken = (palette: ThemeVariables, name: string) =>
  colorOf(palette, `var(--${name})`);

const HEX = /#([0-9a-f]{3,8})\b/gi;
const COLOR = /^(?:#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, [\d.]+\))$/i;
const SHADOW = /^(?:-?\d+(?:px)? ){2,4}rgba\(\d+, \d+, \d+, [\d.]+\)$/;

const plainHex = (css: string) =>
  css.replace(HEX, (match, digits: string) => {
    if (![3, 4, 6, 8].includes(digits.length)) return match;

    const full =
      digits.length < 6
        ? Array.from(digits)
            .map((digit) => digit + digit)
            .join('')
        : digits;

    const color = `#${full.slice(0, 6).toLowerCase()}`;

    if (full.length === 6) return color;

    const alpha = Math.round((Number.parseInt(full.slice(6), 16) / 255) * 1000) / 1000;

    return `rgba(${channels(color).join(', ')}, ${alpha})`;
  });

export const concreteTokens = (theme: Theme, defaults: Map<string, string>) => {
  const palette = themeVariables(theme, defaults);
  const tokens: Record<string, string> = {};

  for (const name of palette.variables.keys()) {
    const value = plainHex(drawnToken(palette, name));

    if (COLOR.test(value) || SHADOW.test(value)) tokens[name] = value;
  }

  return tokens;
};
