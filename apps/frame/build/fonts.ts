import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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

export const FRAME_FONTS = [
  { file: 'roboto.woff2', weights: '300:600' },
  { file: 'jetbrains-mono.woff2', weights: '400:500' },
] as const;

/** The native app's static cuts, by the weights its screens draw. */
const ANDROID_FONTS = [
  { file: 'roboto.woff2', name: 'roboto', weights: [300, 400, 500, 600] },
  { file: 'jetbrains-mono.woff2', name: 'jetbrains-mono', weights: [400, 500] },
] as const;

const fonttools = (args: string[]) => Bun.$`uvx --from ${FONTTOOLS} ${args}`.quiet();

const subset = (input: string, output: string, flavor: string[]) =>
  fonttools([
    'pyftsubset',
    input,
    `--unicodes=${LATIN}`,
    '--layout-features=kern,liga,calt,tnum',
    ...flavor,
    `--output-file=${output}`,
  ]);

const webFont = async (scratch: string, { file, weights }: (typeof FRAME_FONTS)[number]) => {
  const instanced = join(scratch, `${file}.ttf`);

  await fonttools([
    'fonttools',
    'varLib.instancer',
    join(SOURCE, file),
    `wght=${weights}`,
    '-o',
    instanced,
  ]);
  await subset(instanced, join(TARGET, file), ['--flavor=woff2']);
  console.log(`${file}: ${Bun.file(join(TARGET, file)).size} bytes`);
};

const androidFont = async (scratch: string, file: string, name: string, weight: number) => {
  const instanced = join(scratch, `${name}-${weight}.ttf`);
  const target = join(ANDROID_TARGET, `${name}-${weight}.ttf`);

  await fonttools([
    'fonttools',
    'varLib.instancer',
    join(SOURCE, file),
    `wght=${weight}`,
    '--static',
    '-o',
    instanced,
  ]);
  await subset(instanced, target, []);
  console.log(`${name}-${weight}.ttf: ${Bun.file(target).size} bytes`);
};

const webFonts = (scratch: string) => FRAME_FONTS.map((font) => webFont(scratch, font));

const androidFonts = (scratch: string) =>
  ANDROID_FONTS.flatMap(({ file, name, weights }) =>
    weights.map((weight) => androidFont(scratch, file, name, weight)),
  );

if (import.meta.main) {
  const scratch = await mkdtemp(join(tmpdir(), 'visor-frame-fonts-'));

  try {
    await Promise.all(process.argv[2] === 'android' ? androidFonts(scratch) : webFonts(scratch));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
