// oxlint-disable-next-line visor/comments -- https://github.com/blackboardsh/electrobun/commit/c9c5f0b84 fixes this from 2.0.9
/**
 * Electrobun 2.0.8 hands its native side the address of a text and lets go of the text itself. If Bun
 * cleans up its memory before the call is made, the native side reads something else, and the app
 * can't open its window: "Failed to parse webview secret key byte".
 */
const FREED = `const buff = Buffer.from(jsString + appendWith, "utf8");
  return ptr(buff);`;

const KEPT = `const buff = Buffer.from(jsString + appendWith, "utf8");
  const kept = toCString.kept ??= new Set;
  if (kept.size === 0)
    setImmediate(() => kept.clear());
  kept.add(buff);
  return ptr(buff);`;

const withKeptText = (script: string) => {
  const parts = script.split(FREED);

  if (parts.length !== 2) {
    throw new Error(
      'The app’s script should hold Electrobun’s toCString exactly once. From Electrobun 2.0.9 on, this step can go.',
    );
  }

  return parts.join(KEPT);
};

export const keepText = async (build: string) => {
  const [script, ...others] = new Bun.Glob('**/app/bun/index.js').scanSync({
    cwd: build,
    absolute: true,
  });

  if (!script || others.length) throw new Error('The app should hold one script of its own.');

  await Bun.write(script, withKeptText(await Bun.file(script).text()));
};
