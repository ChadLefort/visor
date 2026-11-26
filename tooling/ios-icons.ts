// Draws the iPhone app's icons, one per built-in theme, its launch mark, from the Sentinel mark in
// each theme's panel and accent, the model providers' marks and the Code tree's file icons the web
// app draws: `bun tooling/ios-icons.ts`. Run it again when the mark, a built-in theme or an icon changes.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createFileTreeIconResolver, getBuiltInSpriteSheet } from '@pierre/trees';
import { sentinelPaths } from '@visor/brand/svg';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { JiraIcon, PROVIDER_MARKS, ProviderIcon } from '@visor/ui/BrandIcons';
import { INSTANCE_ICON_LABELS, InstanceGlyph } from '@visor/ui/instance-icons';
import { chromium } from 'playwright';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ROOT } from './repo';

export const ASSETS = join(ROOT, 'apps/ios/Visor/Assets.xcassets');
export const WIDGET_ASSETS = join(ROOT, 'apps/ios/VisorWidgets/Assets.xcassets');
const INFO = { author: 'xcode', version: 1 };

/** The icon a theme's id gives: One Dark's is the app's own, the rest are alternates. */
export const iconName = (id: string) => (id === 'one-dark' ? 'AppIcon' : `AppIcon-${id}`);

// The mark fills most of the tile, as iPhone icons do; iOS rounds the corners.
// Sentinel large on the theme's panel, in the brand's accent glow: two soft halos a share of its size,
// a touch stronger than on screen so they still read at icon size.
const iconSvg = (panel: string, accent: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="1024" height="1024"><defs><filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="0" stdDeviation="2.4" flood-color="${accent}" flood-opacity="0.32"/><feDropShadow dx="0" dy="0" stdDeviation="0.7" flood-color="${accent}" flood-opacity="0.22"/></filter></defs><rect width="64" height="64" fill="${panel}"/><svg x="5" y="5" width="54" height="54" viewBox="0 0 64 64" shape-rendering="crispEdges" filter="url(#glow)">${sentinelPaths(accent)}</svg></svg>`;

const markSvg = (accent: string, size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" shape-rendering="crispEdges">${sentinelPaths(accent)}</svg>`;

const rgb = (hex: string) => {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

  return { red: red?.toFixed(3), green: green?.toFixed(3), blue: blue?.toFixed(3), alpha: '1.000' };
};

const colorSet = (hex: string) => ({
  colors: [{ idiom: 'universal', color: { 'color-space': 'srgb', components: rgb(hex) } }],
  info: INFO,
});

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const render = async (svg: string, size: number) => {
  const browser = await chromium.launch();

  try {
    const page = await browser.newPage({ viewport: { width: size, height: size } });

    await page.setContent(`<style>body{margin:0;background:transparent}</style>${svg}`);

    return await page.screenshot({ type: 'png', omitBackground: true });
  } finally {
    await browser.close();
  }
};

const writeSet = async (
  folder: string,
  contents: unknown,
  files: Record<string, Uint8Array> = {},
) => {
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'Contents.json'), json(contents));

  for (const [name, data] of Object.entries(files)) await writeFile(join(folder, name), data);
};

export const FILE_ICONS = join(ROOT, 'apps/ios/Visor/Code/file-icons.json');

// The keys of one of the icon package's lookup tables, which its resolver reads but doesn't export.
const tableKeys = (source: string, table: string) => {
  const body = source.split(`const ${table} = {`)[1]?.split('\n};')[0] ?? '';

  return [...body.matchAll(/^\t"?([^":\n]+)"?: "[\w-]+",?$/gm)].map(([, key]) => key ?? '');
};

/**
 * The Code tree's file icons as the web's tree draws them: each built-in icon as a template image,
 * which file names and extensions show which, and each icon's color from the web's CSS.
 */
const fileIconTable = async () => {
  const resolver = createFileTreeIconResolver('complete');

  const token = (path: string) =>
    resolver.resolveIcon('file-tree-icon-file', path).token ?? 'default';

  const source = await readFile(
    join(ROOT, 'node_modules/@pierre/trees/dist/builtInIcons.js'),
    'utf8',
  );

  const names: Record<string, string> = {};
  const extensions: Record<string, string> = {};

  // Each entry is checked against the resolver, so a table read wrong only leaves the entry out.
  for (const name of tableKeys(source, 'BUILT_IN_FILE_NAME_TOKENS')) names[name] = token(name);

  for (const extension of [
    ...tableKeys(source, 'BUILT_IN_FILE_EXTENSION_TOKENS'),
    ...tableKeys(source, 'COMPLETE_EXTENSION_OVERRIDES'),
  ]) {
    const found = token(`file.${extension}`);

    if (found !== 'default') extensions[extension] = found;
  }

  const css = await readFile(
    join(ROOT, 'packages/editor/src/tree/assets/file-type-icon.css'),
    'utf8',
  );

  const colors: Record<string, string> = {};

  for (const [, tokens = '', color = ''] of css.matchAll(
    /:is\(([^)]*)\)\s*\{\s*color:\s*var\(--([\w-]+)\)/g,
  ))
    for (const [, item] of tokens.matchAll(/data-icon-token='([\w-]+)'/g))
      if (item) colors[item] = color;

  return { names, extensions, colors };
};

export const fileIconsJson = async () => json(await fileIconTable());

const fileTypeSymbols = () => {
  const sprite = getBuiltInSpriteSheet('complete');

  return [...sprite.matchAll(/<symbol id="file-tree-builtin-([\w-]+)" viewBox="([^"]+)"/g)].map(
    ([, id = '', viewBox = '0 0 16 16']) => ({ sprite, id, viewBox }),
  );
};

const drawFileTypes = async () => {
  for (const { sprite, id, viewBox } of fileTypeSymbols()) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" color="#000" width="48" height="48" viewBox="${viewBox}">${sprite}<use href="#file-tree-builtin-${id}"/></svg>`;

    await writeSet(
      join(ASSETS, `FileType-${id}.imageset`),
      {
        images: [{ filename: 'icon.png', idiom: 'universal', scale: '3x' }],
        info: INFO,
        properties: { 'template-rendering-intent': 'template' },
      },
      { 'icon.png': await render(svg, 48) },
    );
  }
};

const ONE_DARK = BUILT_IN_THEMES[0]?.palette;

const INSTANCE_ICONS = Object.keys(INSTANCE_ICON_LABELS) as (keyof typeof INSTANCE_ICON_LABELS)[];

export const colorSets = () => {
  if (!ONE_DARK) throw new Error('No built-in themes.');

  return {
    [join(ASSETS, 'LaunchBackground.colorset')]: colorSet(ONE_DARK.bg),
    [join(ASSETS, 'AccentColor.colorset')]: colorSet(ONE_DARK.accent),
    [join(WIDGET_ASSETS, 'AccentColor.colorset')]: colorSet(ONE_DARK.accent),
    [join(WIDGET_ASSETS, 'WidgetBackground.colorset')]: colorSet(ONE_DARK.bg),
  };
};

export const drawnSets = () => [
  ...BUILT_IN_THEMES.map(({ id }) => `${iconName(id)}.appiconset`),
  'LaunchMark.imageset',
  ...PROVIDER_MARKS.map(({ name }) => `Provider-${name}.imageset`),
  'Brand-Jira.imageset',
  ...INSTANCE_ICONS.map((icon) => `Instance-${icon}.imageset`),
  ...fileTypeSymbols().map(({ id }) => `FileType-${id}.imageset`),
];

const drawAppIcons = async (oneDark: (typeof BUILT_IN_THEMES)[number]) => {
  for (const theme of BUILT_IN_THEMES) {
    const png = await render(iconSvg(theme.palette.panel, theme.palette.accent), 1024);

    await writeSet(
      join(ASSETS, `${iconName(theme.id)}.appiconset`),
      {
        images: [{ filename: 'icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
        info: INFO,
      },
      { 'icon.png': png },
    );
  }

  const mark = await render(markSvg(oneDark.palette.accent, 360), 360);

  await writeSet(
    join(ASSETS, 'LaunchMark.imageset'),
    { images: [{ filename: 'mark.png', idiom: 'universal', scale: '3x' }], info: INFO },
    { 'mark.png': mark },
  );
};

const drawProviderMarks = async () => {
  // Each mark as the web draws it, from a provider its rule matches, at three times 16 points.
  for (const { name, sample } of PROVIDER_MARKS) {
    const svg = renderToStaticMarkup(
      createElement(ProviderIcon, { provider: sample, size: 48, colored: true }),
    );

    await writeSet(
      join(ASSETS, `Provider-${name}.imageset`),
      {
        images: [{ filename: 'mark.png', idiom: 'universal', scale: '3x' }],
        info: INFO,
        // A mark in the text's color takes the theme's, as on the web.
        ...(svg.includes('fill="currentColor"')
          ? { properties: { 'template-rendering-intent': 'template' } }
          : {}),
      },
      { 'mark.png': await render(svg, 48) },
    );
  }

  // Jira's mark in its own blue, for its place in the sidebar and the palette.
  await writeSet(
    join(ASSETS, 'Brand-Jira.imageset'),
    { images: [{ filename: 'mark.png', idiom: 'universal', scale: '3x' }], info: INFO },
    {
      'mark.png': await render(
        renderToStaticMarkup(createElement(JiraIcon, { size: 48, colored: true })),
        48,
      ),
    },
  );
};

const drawInstanceGlyphs = async () => {
  // Every glyph a linked instance's badge can show, the machines and the systems' logos, drawn by the
  // web's own InstanceGlyph, in the badge's ink.
  for (const icon of INSTANCE_ICONS) {
    const glyph = renderToStaticMarkup(createElement(InstanceGlyph, { icon }))
      .replace(/width="14" height="14"/, 'width="72" height="72"')
      .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" color="#000" ');

    await writeSet(
      join(ASSETS, `Instance-${icon}.imageset`),
      {
        images: [{ filename: 'logo.png', idiom: 'universal', scale: '3x' }],
        info: INFO,
        properties: { 'template-rendering-intent': 'template' },
      },
      {
        'logo.png': await render(glyph, 72),
      },
    );
  }
};

const main = async () => {
  const oneDark = BUILT_IN_THEMES[0];

  if (!oneDark) throw new Error('No built-in themes.');

  await writeSet(ASSETS, { info: INFO });
  await writeSet(WIDGET_ASSETS, { info: INFO });

  await drawAppIcons(oneDark);
  await drawProviderMarks();
  await drawInstanceGlyphs();

  for (const [folder, contents] of Object.entries(colorSets())) await writeSet(folder, contents);

  await writeFile(FILE_ICONS, await fileIconsJson());
  await drawFileTypes();
};

if (import.meta.main) await main();
