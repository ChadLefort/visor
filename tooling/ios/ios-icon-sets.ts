import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createFileTreeIconResolver, getBuiltInSpriteSheet } from '@pierre/trees';
import { KIND_ICONS } from '@visor/app/src/web/bot/overview/kind-icons';
import { SECTION_ICONS } from '@visor/app/src/web/settings/section-icons';
import { VIEW_ICONS } from '@visor/app/src/web/views/view-icons';
import { EYE_DOT } from '@visor/brand/dither/still-eye';
import { stillEyePng } from '@visor/brand/dither/still-eye.node';
import { appIconLayers, iconPng, macIconset } from '@visor/brand/image.node';
import {
  autoTheme,
  BUILT_IN_THEMES,
  contrast,
  readableColor,
} from '@visor/shared/appearance/themes';
import type { Scheme } from '@visor/shared/appearance/themes';
import { SEARCH_ENGINES } from '@visor/shared/browser/search-engine';
import { HOME_EYE } from '@visor/shared/layout/desktop-layout';
import { objectKeys } from '@visor/shared/object-keys';
import {
  BeszelIcon,
  ChromeIcon,
  ClaudeCodeIcon,
  DiscordIcon,
  GithubIcon,
  GoogleIcon,
  HomeAssistantIcon,
  HomepageIcon,
  ImmichIcon,
  JiraIcon,
  NeovimIcon,
  providerColor,
  ProviderIcon,
  VaultwardenIcon,
  VscodeIcon,
  ZedIcon,
} from '@visor/ui/marks/BrandIcons';
import { INSTANCE_ICON_LABELS, InstanceGlyph } from '@visor/ui/marks/instance-icons';
import { PROVIDER_MARKS } from '@visor/ui/marks/provider-marks';
import { SearchEngineIcon } from '@visor/ui/marks/SearchEngineIcon';
import { chromium } from 'playwright';
import type { ComponentType } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ROOT } from '../repo';

const ASSETS = join(ROOT, 'packages/apple/VisorUI/Assets.xcassets');
const MAC_ASSETS = join(ROOT, 'apps/macos/VisorMac/Assets.xcassets');
export const WIDGET_ASSETS = join(ROOT, 'apps/ios/VisorWidgets/Assets.xcassets');
export const FILE_ICONS = join(ROOT, 'packages/apple/VisorUI/Code/Files/file-icons.json');
export const INFO = { author: 'xcode', version: 1 };

const [DARK_THEME] = BUILT_IN_THEMES;

if (!DARK_THEME) throw new Error('No built-in themes.');

const ONE_DARK = DARK_THEME.palette;

const WCAG_PICTURE_CONTRAST = 3;

const INSTANCE_ICONS = objectKeys(INSTANCE_ICON_LABELS);

const TEMPLATE = { 'template-rendering-intent': 'template' };

const iconName = (id: string) => (id === 'one-dark' ? 'AppIcon' : `AppIcon-${id}`);

const rgb = (hex: string) => {
  const [red, green, blue] = [1, 3, 5].map(
    (at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255,
  );

  return { red: red?.toFixed(3), green: green?.toFixed(3), blue: blue?.toFixed(3), alpha: '1.000' };
};

const srgb = (hex: string) => ({
  idiom: 'universal',
  color: { 'color-space': 'srgb', components: rgb(hex) },
});

const DARK = [{ appearance: 'luminosity', value: 'dark' }];

const colorSet = (hex: string, dark?: string) => ({
  colors: [srgb(hex), ...(dark ? [{ appearances: DARK, ...srgb(dark) }] : [])],
  info: INFO,
});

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

// The keys of one of the icon package's lookup tables, which its resolver reads but doesn't export.
const tableKeys = (source: string, table: string) => {
  const body = source.split(`const ${table} = {`)[1]?.split('\n};')[0] ?? '';

  return [...body.matchAll(/^\t"?([^":\n]+)"?: "[\w-]+",?$/gm)].map(([, key]) => key ?? '');
};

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
  )) {
    for (const [, item] of tokens.matchAll(/data-icon-token='([\w-]+)'/g)) {
      if (item) colors[item] = color;
    }
  }

  return { names, extensions, colors };
};

export const fileIconsJson = async () => `${JSON.stringify(await fileIconTable(), null, 2)}\n`;

export const colorSets = () => ({
  [join(ASSETS, 'LaunchBackground.colorset')]: colorSet(
    autoTheme('light').palette.bg,
    autoTheme('dark').palette.bg,
  ),
  [join(ASSETS, 'AccentColor.colorset')]: colorSet(ONE_DARK.accent),
  [join(WIDGET_ASSETS, 'AccentColor.colorset')]: colorSet(ONE_DARK.accent),
  [join(WIDGET_ASSETS, 'WidgetBackground.colorset')]: colorSet(ONE_DARK.bg),
});

type DrawnSet = {
  name: string;
  draw: () => Promise<{ contents: unknown; files: Record<string, Uint8Array> }>;
};

const imageSet = (
  name: string,
  filename: string,
  picture: () => Promise<Uint8Array>,
  template: boolean,
  dark?: () => Promise<Uint8Array>,
): DrawnSet => ({
  name,
  draw: async () => ({
    contents: {
      // oxlint-disable-next-line visor/comments -- Mac asset catalogs drop 3x images
      // A Mac's asset catalog drops 3x pictures, so the Mac takes the same one at 2x.
      images: [
        { filename, idiom: 'universal', scale: '3x' },
        { filename, idiom: 'mac', scale: '2x' },
        ...(dark
          ? [
              { appearances: DARK, filename: 'dark.png', idiom: 'universal', scale: '3x' },
              { appearances: DARK, filename: 'dark.png', idiom: 'mac', scale: '2x' },
            ]
          : []),
      ],
      info: INFO,
      ...(template ? { properties: TEMPLATE } : {}),
    },
    files: { [filename]: await picture(), ...(dark ? { 'dark.png': await dark() } : {}) },
  }),
});

const macIcons = () =>
  macIconset().map(({ name, png }) => {
    const [, size = '', scale] = /icon_(\d+x\d+)(@2x)?/.exec(name) ?? [];

    return { image: { filename: name, idiom: 'mac', size, scale: scale ? '2x' : '1x' }, name, png };
  });

const appIcons = () =>
  BUILT_IN_THEMES.map((theme): DrawnSet => ({
    name: `${iconName(theme.id)}.appiconset`,
    draw: async () => {
      const mac = theme.id === 'one-dark' ? macIcons() : [];

      return {
        contents: {
          images: [
            { filename: 'icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' },
            ...mac.map(({ image }) => image),
          ],
          info: INFO,
        },
        files: {
          'icon.png': iconPng(1024, {
            colors: { accent: theme.palette.accent, background: theme.palette.bg },
          }),
          ...Object.fromEntries(mac.map(({ name, png }) => [name, png])),
        },
      };
    },
  }));

const onDark = (svg: string, color: string | undefined) => {
  if (!color || !svg.includes(`fill="${color}"`)) return undefined;

  if (contrast(color, ONE_DARK.panel) >= WCAG_PICTURE_CONTRAST) return undefined;

  return () => render(svg.replaceAll(color, readableColor(color, DARK_THEME)), 48);
};

const providerMarks = () =>
  PROVIDER_MARKS.map(({ name, sample }) => {
    const svg = renderToStaticMarkup(
      createElement(ProviderIcon, { provider: sample, size: 48, colored: true }),
    );

    return imageSet(
      `Provider-${name}.imageset`,
      'mark.png',
      () => render(svg, 48),
      svg.includes('fill="currentColor"'),
      onDark(svg, providerColor(sample)),
    );
  });

const BRAND_MARKS: Record<string, ComponentType<{ size: number; colored?: boolean }>> = {
  Beszel: BeszelIcon,
  Chrome: ChromeIcon,
  ClaudeCode: ClaudeCodeIcon,
  Discord: DiscordIcon,
  Github: GithubIcon,
  Google: GoogleIcon,
  HomeAssistant: HomeAssistantIcon,
  Homepage: HomepageIcon,
  Immich: ImmichIcon,
  Jira: JiraIcon,
  Neovim: NeovimIcon,
  Vaultwarden: VaultwardenIcon,
  Vscode: VscodeIcon,
  Zed: ZedIcon,
};

const brandMarks = () =>
  Object.entries(BRAND_MARKS).map(([name, icon]) => {
    const svg = renderToStaticMarkup(createElement(icon, { size: 48, colored: name !== 'Jira' }));

    return imageSet(
      `Brand-${name}.imageset`,
      'mark.png',
      () => render(svg, 48),
      svg.includes('currentColor'),
    );
  });

const LINE_ICONS = [
  VIEW_ICONS.bot,
  VIEW_ICONS.code,
  VIEW_ICONS.work,
  KIND_ICONS.heartbeat,
  SECTION_ICONS['home-lab'],
];

const lineIcons = () =>
  LINE_ICONS.map((icon) => {
    const svg = renderToStaticMarkup(
      createElement(icon, { size: 78, color: '#000', viewBox: '1 1 22 22' }),
    );

    return imageSet(`Icon-${icon.displayName}.imageset`, 'icon.png', () => render(svg, 78), true);
  });

const searchEngines = () =>
  SEARCH_ENGINES.map(({ id }) => {
    const svg = renderToStaticMarkup(createElement(SearchEngineIcon, { engine: id, size: 48 }));

    return imageSet(`SearchEngine-${id}.imageset`, 'mark.png', () => render(svg, 48), false);
  });

const instanceGlyphs = () =>
  INSTANCE_ICONS.map((icon) => {
    const glyph = renderToStaticMarkup(createElement(InstanceGlyph, { icon }))
      .replace(/width="14" height="14"/, 'width="72" height="72"')
      .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" color="#000" ');

    return imageSet(`Instance-${icon}.imageset`, 'logo.png', () => render(glyph, 72), true);
  });

const fileTypes = () => {
  const sprite = getBuiltInSpriteSheet('complete');

  return [...sprite.matchAll(/<symbol id="file-tree-builtin-([\w-]+)" viewBox="([^"]+)"/g)].map(
    ([, id = '', viewBox = '0 0 16 16']) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" color="#000" width="48" height="48" viewBox="${viewBox}">${sprite}<use href="#file-tree-builtin-${id}"/></svg>`;

      return imageSet(`FileType-${id}.imageset`, 'icon.png', () => render(svg, 48), true);
    },
  );
};

const launchMark = (scheme: Scheme) => () =>
  Promise.resolve(
    stillEyePng({
      palette: autoTheme(scheme).palette,
      width: HOME_EYE.phone * 3,
      height: HOME_EYE.phone * 3,
      cells: HOME_EYE.phone / EYE_DOT,
      dot: EYE_DOT * 3,
      radius: HOME_EYE.phone / EYE_DOT / 2,
    }),
  );

const macIconLayers = () => {
  const { tile, accent, ink } = appIconLayers();

  return [
    imageSet('IconTile.imageset', 'tile.png', () => Promise.resolve(tile), true),
    imageSet('IconAccent.imageset', 'accent.png', () => Promise.resolve(accent), true),
    imageSet('IconInk.imageset', 'ink.png', () => Promise.resolve(ink), false),
  ];
};

const sharedSets = (): DrawnSet[] => [
  ...appIcons(),
  imageSet('LaunchMark.imageset', 'mark.png', launchMark('light'), false, launchMark('dark')),
  ...providerMarks(),
  ...brandMarks(),
  ...lineIcons(),
  ...searchEngines(),
  ...instanceGlyphs(),
  ...fileTypes(),
];

export const drawnSets = () => ({ [ASSETS]: sharedSets(), [MAC_ASSETS]: macIconLayers() });
