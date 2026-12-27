import { heapStats } from 'bun:jsc';
import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { keepText } from './kept-text';

const scriptWith = (ptr: string) => `function toCString(jsString, addNullTerminator = true) {
  let appendWith = "";
  if (addNullTerminator && !jsString.endsWith("\\x00")) {
    appendWith = "\\x00";
  }
  const buff = Buffer.from(jsString + appendWith, "utf8");
  return ${ptr}(buff);
}
`;

const built = async (script: string) => {
  const build = await mkdtemp(join(tmpdir(), 'visor-kept-text-'));
  const file = join(build, 'Visor/Resources/app/bun/index.js');

  try {
    await Bun.write(file, script);
    await keepText(build);

    return await Bun.file(file).text();
  } finally {
    await rm(build, { recursive: true, force: true });
  }
};

const textsInMemory = () => {
  Bun.gc(true);

  return heapStats().objectTypeCounts.Uint8Array ?? 0;
};

// oxlint-disable-next-line visor/comments -- Bun's bundler numbers a name that two files use
test.each(['ptr', 'ptr2'])(
  'a text keeps its memory until the native call after %s is over, and not longer',
  async (ptr) => {
    const toCString: (text: string) => number = new Function(
      ptr,
      `${await built(scriptWith(ptr))}; return toCString;`,
    )((buffer: Buffer) => buffer.byteLength);

    const before = textsInMemory();

    for (let count = 0; count < 100; count += 1) expect(toCString('views://')).toBe(9);

    expect(textsInMemory() - before).toBeGreaterThanOrEqual(100);

    await nextTurn();

    expect(textsInMemory() - before).toBeLessThan(10);
  },
);

test.each([
  ['has none', 'function toCString(value) {}'],
  ['has two', scriptWith('ptr').repeat(2)],
])('refuses a script that %s', async (_, script) => {
  await expect(built(script)).rejects.toThrow('exactly once');
});
