import { expect, it } from 'bun:test';

import { coverTiltAt, FRAME_TILT_CASES } from './frame-covers';

it("snaps a cover's tilt to its nearest step", () => {
  for (const { tilt, shows } of FRAME_TILT_CASES) expect(coverTiltAt(tilt)).toBe(shows);
});
