import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { BUILT_IN_THEMES, contrast, mixHex, PALETTE_KEYS } from '@visor/shared/appearance/themes';
import {
  cssDeclarations as declarations,
  cssProperty as property,
  cssRules as rules,
  cssVariables as variables,
  drawnToken as drawn,
  rawToken as raw,
  rootDeclarations,
  type ThemeVariables,
  themeVariables as palette,
  tokenValue,
} from '@visor/ui/themes/tokens';

import {
  BASE_CSS,
  COLOR_NOTES,
  META,
  RADIUS_NOTES,
  SHADOW_NOTE,
  SHADOW_NOTES,
  SIZE_NOTES,
  SPACE_NOTES,
  TOKENS_CSS,
  TYPE_GROUPS,
} from './notes';

// Repository paths: the sources are ui's and shared's, and the output is this package.
const ROOT = resolve(import.meta.dir, '../../..');
const OUTPUT = 'packages/design-system';

// The artifact holds at most eight themes: the default, every light theme, then four darks.
const THEMES = [
  'one-dark',
  'github-light',
  'catppuccin-latte',
  'solarized-light',
  'dracula',
  'catppuccin-mocha',
  'tokyo-night',
  'nord',
];

// Files the artifact publishes straight from the repo, by their path in the artifact.
const REPO_FILES = {
  'licenses/Roboto-OFL.txt': 'packages/ui/src/assets/fonts/Roboto-OFL.txt',
  'licenses/JetBrainsMono-OFL.txt': 'packages/ui/src/assets/fonts/JetBrainsMono-OFL.txt',
};

const existing = (path: string) => {
  if (!existsSync(join(ROOT, path))) throw new Error(`Missing ${path}`);

  return path;
};

const read = (path: string) => readFileSync(join(ROOT, existing(path)), 'utf8');

type Palette = ThemeVariables;

const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

// The themes where a text and ground pair misses AA, with the ratio each reaches.
const misses = (
  palettes: Palette[],
  pair: (palette: Palette) => [string, string],
  label: (name: string, ratio: number) => string,
) =>
  palettes.flatMap((palette) => {
    const ratio = Math.round(contrast(...pair(palette)) * 100) / 100;

    return ratio < 4.5 ? [label(palette.theme.name, ratio)] : [];
  });

const measuredNotes = (palettes: Palette[]): Record<string, string> => {
  const muted = misses(
    palettes,
    (palette) => [drawn(palette, 'muted'), drawn(palette, 'panel-light')],
    (name, ratio) => `${name} on panel-light (${ratio}:1, the neutral badge and counts)`,
  );

  const avatar = misses(
    palettes,
    (palette) => [
      drawn(palette, 'purple'),
      mixHex(drawn(palette, 'panel-solid'), drawn(palette, 'purple'), 0.18),
    ],
    (name, ratio) => `${name} ${ratio}`,
  );

  const danger = (ground: string, label: string) => {
    const names = misses(
      palettes,
      (palette) => [
        drawn(palette, 'red'),
        mixHex(drawn(palette, ground), drawn(palette, 'red'), 0.08),
      ],
      (name, ratio) => `${name} (${ratio})`,
    );

    return names.length ? [`${list(names)} over ${label}`] : [];
  };

  const tint = [...danger('panel-solid', 'panel'), ...danger('bg-solid', 'bg')];

  return {
    muted: muted.length
      ? `, except ${list(muted)}: a source pair below AA, kept as the theme defines it.`
      : '.',
    purple: avatar.length
      ? ` On the owner avatar tile (purple 18% over panel-solid) the initials miss 4.5:1 in ${list(avatar)}: a source pair kept as is; the avatar is aria-hidden beside the owner's name.`
      : '',
    'danger-soft': tint.length
      ? ` danger on this tint misses 4.5:1 in ${tint.join(', and in ')}: a source pair kept as is.`
      : '',
  };
};

// The colors readablePalette moved so they read at AA.
const nudgedNote = (palettes: Palette[], name: string) => {
  const key = PALETTE_KEYS.find((item) => item === name);

  const nudged = palettes.flatMap((palette) => {
    const declared = key && palette.theme.palette[key];
    const color = drawn(palette, name);

    return declared && declared !== color
      ? [`${palette.theme.name} ${declared} draws as ${color}`]
      : [];
  });

  return nudged.length ? ` Nudged to read at 4.5:1 by readablePalette: ${nudged.join('; ')}.` : '';
};

// One alias for every theme stays a plain string; anything else is listed per theme.
const perTheme = (palettes: Palette[], value: (palette: Palette) => string) => {
  const values = palettes.map((palette) => [palette.theme.id, value(palette)] as const);
  const [first = ''] = values.map(([, item]) => item);

  return first.startsWith('{') && values.every(([, item]) => item === first)
    ? first
    : Object.fromEntries(values);
};

const colorTokens = (palettes: Palette[]) => {
  const measured = measuredNotes(palettes);

  return Object.entries(COLOR_NOTES).map(([name, note]) => {
    const value = perTheme(palettes, (palette) => tokenValue(palette, name));
    const alias = typeof value === 'string' ? value.slice(1, -1) : '';

    return {
      name,
      value,
      usage: `${note.replace('{alias}', alias)}${measured[name] ?? ''}${nudgedNote(palettes, name)}`,
    };
  });
};

const scale = (declared: Map<string, string>, notes: Record<string, string>) =>
  Object.entries(notes).map(([name, usage]) => {
    const value = declared.get(name);

    if (value === undefined) throw new Error(`No --${name} in tokens.css`);

    return { name, value, usage };
  });

const fontFaces = () =>
  rules(read(BASE_CSS))
    .filter(({ prelude }) => prelude === '@font-face')
    .map(({ body = '' }) => {
      const face = new Map(declarations(body).map(property));
      const url = /url\('([^']+)'\)/.exec(face.get('src') ?? '')?.[1] ?? '';
      const file = `fonts/${url.split('/').at(-1)}`;

      return {
        family: (face.get('font-family') ?? '').replace(/'/g, ''),
        file,
        weight: face.get('font-weight') ?? '400',
        style: face.get('font-style') ?? 'normal',
        source: existing(join(dirname(BASE_CSS), url)),
      };
    });

const fontStack = (value = '') => value.replace(/\s+/g, ' ').replace(/'/g, '"');

const typography = (base: Map<string, string>, scale: Map<string, string>) => {
  const px = (size: string) =>
    size.endsWith('px') ? size : `${parseFloat(scale.get(size) ?? '') * 16}px`;

  return {
    fonts: fontFaces().map(({ family, file, weight, style }) => ({ family, file, weight, style })),
    families: { sans: fontStack(base.get('font-family')), mono: fontStack(base.get('--mono')) },
    groups: TYPE_GROUPS.map((group) => ({
      ...group,
      styles: group.styles.map(({ name, fontSize, ...style }) => ({
        name,
        fontSize: px(fontSize),
        ...style,
      })),
    })),
  };
};

const palettes = () => {
  const defaults = new Map([
    ...variables(rootDeclarations(read(BASE_CSS))),
    ...variables(rootDeclarations(read(TOKENS_CSS))),
  ]);

  return THEMES.map((id) => {
    const theme = BUILT_IN_THEMES.find((item) => item.id === id);

    if (!theme) throw new Error(`No built-in theme ${id}`);

    return palette(theme, defaults);
  });
};

const tokens = (themes: Palette[]) => {
  const base = rootDeclarations(read(BASE_CSS));
  const scales = variables(rootDeclarations(read(TOKENS_CSS)));

  return {
    name: 'Visor Design System',
    version: 1,
    meta: {
      ...META,
      files: {
        ...Object.fromEntries(fontFaces().map(({ file, source }) => [file, source])),
        ...Object.fromEntries(
          Object.entries(REPO_FILES).map(([file, source]) => [file, existing(source)]),
        ),
      },
    },
    color: {
      themes: themes.map(({ theme }) => ({ id: theme.id, name: theme.name })),
      tokens: colorTokens(themes),
    },
    type: typography(base, scales),
    spacing: { tokens: scale(scales, SPACE_NOTES) },
    radius: { tokens: scale(scales, RADIUS_NOTES) },
    size: { tokens: scale(scales, SIZE_NOTES) },
    shadow: {
      note: SHADOW_NOTE,
      tokens: Object.entries(SHADOW_NOTES).map(([name, usage]) => ({
        name,
        value: perTheme(themes, (palette) => raw(palette, name)),
        usage,
      })),
    },
  };
};

/** design-system/'s generated files, by their path in it. */
export const designSystem = () => {
  const themes = palettes();
  const json = tokens(themes);

  return new Map([['tokens.json', `${JSON.stringify(json, null, 2)}\n`]]);
};

export const DESIGN_SYSTEM = join(ROOT, OUTPUT);

if (import.meta.main) {
  for (const [path, text] of designSystem()) {
    const file = join(DESIGN_SYSTEM, path);

    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  }

  console.log(`Wrote ${OUTPUT}/`);
}
