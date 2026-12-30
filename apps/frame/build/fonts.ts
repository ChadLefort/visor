import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

/**
 * Makes the frame's fonts from the app's: Latin only, each variable font cut to the weights the
 * frame draws, so the WebView loads a third less. With `android`, it writes the native app's
 * instead: one static TTF per weight, since Android 6 draws no variable fonts. It needs `uvx` (from
 * uv) for fontTools, pinned below; the output is checked in, so a build never needs Python. Run it
 * after the app's fonts change: `bun run --cwd apps/frame fonts` and `fonts:android`.
 */
const FONTTOOLS = 'fonttools[woff]==4.60.1';

const SOURCE = resolve(import.meta.dir, '../../../packages/ui/src/assets/fonts');
const TARGET = resolve(import.meta.dir, '../src/assets/fonts');
const ANDROID_TARGET = resolve(import.meta.dir, '../android/src/main/assets/fonts');

// Google Fonts' Latin range, which holds the degree sign and the typographic quotes.
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

const FRAME_FONTS = [
  { file: 'roboto.woff2', weights: '300:600' },
  { file: 'jetbrains-mono.woff2', weights: '400:500' },
] as const;

const ANDROID_FONTS = [
  { file: 'roboto.woff2', name: 'roboto', weights: [300, 400, 500, 600] },
  { file: 'jetbrains-mono.woff2', name: 'jetbrains-mono', weights: [400, 500] },
] as const;

const fonttools = (args: string[]) => Bun.$`uvx --from ${FONTTOOLS} ${args}`.quiet();

type Cut = { file: string; weights: string; target: string; android: boolean };

const cut = async (scratch: string, { file, weights, target, android }: Cut) => {
  const instanced = join(scratch, `${basename(target)}.ttf`);

  await fonttools([
    'fonttools',
    'varLib.instancer',
    join(SOURCE, file),
    `wght=${weights}`,
    ...(android ? ['--static'] : []),
    '-o',
    instanced,
  ]);
  await fonttools([
    'pyftsubset',
    instanced,
    `--unicodes=${LATIN}`,
    '--layout-features=kern,liga,calt,tnum',
    ...(android ? [] : ['--flavor=woff2']),
    `--output-file=${target}`,
  ]);
  console.log(`${basename(target)}: ${Bun.file(target).size} bytes`);
};

const webCuts = () =>
  FRAME_FONTS.map((font): Cut => ({ ...font, target: join(TARGET, font.file), android: false }));

const androidCuts = () =>
  ANDROID_FONTS.flatMap(({ file, name, weights }) =>
    weights.map((weight): Cut => {
      const target = join(ANDROID_TARGET, `${name}-${weight}.ttf`);

      return { file, weights: `${weight}`, target, android: true };
    }),
  );

if (import.meta.main) {
  const scratch = await mkdtemp(join(tmpdir(), 'visor-frame-fonts-'));

  try {
    const cuts = process.argv[2] === 'android' ? androidCuts() : webCuts();

    await Promise.all(cuts.map((font) => cut(scratch, font)));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
