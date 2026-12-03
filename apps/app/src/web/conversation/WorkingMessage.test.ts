import { expect, test } from 'bun:test';

import { WORKING_SHIMMER } from '@visor/shared/appearance/working-shimmer';

test('working-message.css shimmers as WORKING_SHIMMER says, which the iPhone app draws too', async () => {
  const css = await Bun.file(`${import.meta.dir}/assets/working-message.css`).text();
  const keyframes = css.slice(css.indexOf('@keyframes working-shimmer'));
  const stop = (share: number) => `${Math.round(share * 100)}%`;

  expect(css).toContain(
    `animation: working-shimmer ${WORKING_SHIMMER.periodMs / 1000}s linear infinite`,
  );
  expect(keyframes).toContain(`  ${stop(WORKING_SHIMMER.fall)},\n`);
  expect(keyframes).toContain(
    `  ${stop(WORKING_SHIMMER.rise)} {\n    opacity: ${WORKING_SHIMMER.peak};`,
  );
});
