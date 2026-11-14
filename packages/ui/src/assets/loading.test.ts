import { expect, test } from 'bun:test';

import { SCAN, SCAN_MS } from '@visor/brand/intro';

test("the loader's scan keyframes play the shared scan at its pace", async () => {
  const css = await Bun.file(`${import.meta.dir}/loading.css`).text();
  const block = css.slice(css.indexOf('@keyframes sentinel-scan'));
  const body = block.slice(0, block.indexOf('\n}'));

  const stops = [...body.matchAll(/([\d.]+)% \{\s*translate: (-?\d+)(?:px)?;/g)].map(
    ([, at, offset]) => ({ at: Number(at), offset: Number(offset) }),
  );

  // With step-end, each stop holds until the next, so every step of the scan shows its offset.
  const shown = SCAN.map(
    (_, step) =>
      stops.findLast(({ at }) => at <= (step / SCAN.length) * 100 + 0.001)?.offset ?? Number.NaN,
  );

  expect(shown).toEqual(SCAN);
  expect(css).toContain(`animation: sentinel-scan ${SCAN_MS / 1000}s step-end infinite;`);
});
