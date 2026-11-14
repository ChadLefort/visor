import tokens from '@visor/design-system/tokens.json' with { type: 'json' };

import { derivedTokens } from '../src/theme/derived.ts';
import { scaledLength } from './scale.ts';

/** The theme the frame draws before the stream names one: Visor's default, One Dark. */
const DEFAULT_THEME = 'one-dark';

type Value = string | Record<string, string>;

const HEX = /^#[0-9a-f]{6}$/i;
const RGBA = /^rgba\(\s*\d{1,3},\s*\d{1,3},\s*\d{1,3},\s*(?:0|1|0?\.\d+)\)$/;
const REFERENCE = /^\{([\w-]+)\}$/;
const LENGTH = /^-?\d+px$/;

const themed = (value: Value, name: string, theme = DEFAULT_THEME) => {
  const found = typeof value === 'string' ? value : value[theme];

  if (found === undefined) throw new Error(`Token ${name} has no ${theme} value.`);

  return found;
};

/**
 * A theme's colors from the design system, One Dark unless named, references resolved, each a
 * six-digit hex or an `rgba()`: the frame's WebView 106 rejects four and eight-digit hex and has no
 * `color-mix()`.
 */
export const colorTokens = (theme = DEFAULT_THEME) => {
  const raw = new Map(
    tokens.color.tokens.map((token) => [token.name, themed(token.value, token.name, theme)]),
  );

  const resolve = (name: string, seen: string[] = []): string => {
    const value = raw.get(name);

    if (value === undefined) throw new Error(`Unknown token ${name} (from ${seen.join(', ')}).`);

    const reference = REFERENCE.exec(value)?.[1];

    if (!reference) return value;

    if (seen.includes(reference)) throw new Error(`Token ${name} refers to itself.`);

    return resolve(reference, [...seen, name]);
  };

  return new Map(
    [...raw.keys()].map((name) => {
      const value = resolve(name);

      if (!HEX.test(value) && !RGBA.test(value))
        throw new Error(`Token ${name} is ${value}, neither six-digit hex nor rgba().`);

      return [name, value.toLowerCase()];
    }),
  );
};

const lengths = (group: { tokens: { name: string; value: Value }[] }) =>
  group.tokens.flatMap((token) => {
    const value = themed(token.value, token.name);

    return LENGTH.test(value) ? [[token.name, scaledLength(value)] as const] : [];
  });

const quoted = (family: string) => family.replaceAll('"', "'");

/**
 * The frame's `:root` defaults: One Dark's colors and what the frame works out from them, spacing,
 * radii and sizes following `--scale`, and font stacks. The stream's theme section replaces the
 * colors once it arrives, and its layout the scale.
 */
export const frameTokensCss = () => {
  const colors = colorTokens();

  const entries = [
    ...colors,
    ...Object.entries(derivedTokens(Object.fromEntries(colors))),
    ...lengths(tokens.spacing),
    ...lengths(tokens.radius),
    ...lengths(tokens.size),
    ['font-sans', quoted(tokens.type.families.sans)],
    ['font-mono', quoted(tokens.type.families.mono)],
  ];

  return `:root {\n  color-scheme: dark;\n  --scale: 1;\n${entries.map(([name, value]) => `  --${name}: ${value};`).join('\n')}\n}\n`;
};
