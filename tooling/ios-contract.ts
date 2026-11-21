// Writes what the iPhone app shares with the web app, the tool catalog, the Sentinel mark and the
// built-in themes with their terminal colors, and copies the app's JetBrains Mono and Nerd Font glyphs from the design system:
// `bun tooling/ios-contract.ts`. `ios-contract.test.ts` checks what's written is what this makes.
import { join } from 'node:path';

import { SENTINEL_LAYERS, SENTINEL_STEEL } from '@visor/brand/sentinel-mark';
import { BUILT_IN_THEMES, readablePalette, terminalPalette } from '@visor/shared/appearance/themes';
import { MEDIA_EXTENSIONS } from '@visor/shared/images/local-images';
import { SAVED_TOOL_NAMES, TOOL_CATALOG } from '@visor/shared/tool-catalog';
import { PROVIDER_MARKS } from '@visor/ui/BrandIcons';

import { ROOT } from './repo';

export const IOS_CONTRACT = 'apps/ios/VisorKit/Sources/VisorKit/Resources/contract.json';

/** The design system's JetBrains Mono, which CoreText reads as it ships, and the copy the app bundles. */
export const MONO_FONT = 'packages/ui/src/assets/fonts/jetbrains-mono.woff2';
export const IOS_MONO_FONT = 'apps/ios/Shared/Fonts/jetbrains-mono.woff2';

/** The web terminal's Nerd Font glyphs, prompt icons and powerline, and the copy the terminal falls back to. */
export const GLYPH_FONT = 'packages/ui/src/assets/fonts/nerd-glyphs.woff2';
export const IOS_GLYPH_FONT = 'apps/ios/Shared/Fonts/nerd-glyphs.woff2';

// The mark's runs as [x, y, width] in its 64 pixel grid; the glow tones follow the accent.
const sentinel = () =>
  SENTINEL_LAYERS.map(({ tone, d }) => ({
    tone,
    color: tone === 'glow' || tone === 'glowdim' ? undefined : SENTINEL_STEEL[tone],
    runs: [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)].map((run) => run.slice(1).map(Number)),
  }));

// Only how a call shows: what a conversation may use stays the server's business.
const SHOWN = ['label', 'kind', 'icon', 'batch', 'role', 'standalone', 'hidden', 'attachment'];

export const iosContract = () =>
  `${JSON.stringify(
    {
      tools: Object.fromEntries(
        Object.entries(TOOL_CATALOG).map(([name, info]) => [
          name,
          Object.fromEntries(Object.entries(info).filter(([key]) => SHOWN.includes(key))),
        ]),
      ),
      renamed: Object.fromEntries(SAVED_TOOL_NAMES),
      sentinel: sentinel(),
      providerMarks: PROVIDER_MARKS,
      media: MEDIA_EXTENSIONS,
      themes: BUILT_IN_THEMES.map((theme) => ({
        id: theme.id,
        name: theme.name,
        scheme: theme.scheme,
        palette: theme.palette,
        terminal: terminalPalette(theme, readablePalette(theme)),
      })),
    },
    null,
    2,
  )}\n`;

if (import.meta.main) {
  await Bun.write(join(ROOT, IOS_CONTRACT), iosContract());
  await Bun.write(join(ROOT, IOS_MONO_FONT), Bun.file(join(ROOT, MONO_FONT)));
  await Bun.write(join(ROOT, IOS_GLYPH_FONT), Bun.file(join(ROOT, GLYPH_FONT)));
  await Bun.write(
    join(ROOT, 'apps/ios/Shared/Fonts/NerdFonts-LICENSE.txt'),
    Bun.file(join(ROOT, 'packages/ui/src/assets/fonts/NerdFonts-LICENSE.txt')),
  );
}
