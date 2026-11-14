import { expect, it } from 'bun:test';

import { failureLine } from './tool-details';

it('skips the lines tools add after the real error', () => {
  expect(failureLine('Error: locked\n[Showing last 50 lines]\n\nCommand exited with code 1')).toBe(
    'Error: locked',
  );
  expect(failureLine(`${'x\n'.repeat(5_000)}Error: locked`)).toBe('Error: locked');
});
