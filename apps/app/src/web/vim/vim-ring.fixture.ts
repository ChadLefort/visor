import type { Locator } from '@playwright/test';
import { expect } from '@visor/testing/browser/browser.fixture';
import { vimModeLabel } from '@visor/ui/vim/vim-modes';
import type { VimModeName } from '@visor/ui/vim/vim-modes';

const RING_COLORS: Record<VimModeName, string> = {
  normal: '--info',
  insert: '--accent',
  visual: '--yellow',
  'visual-line': '--yellow',
  search: '--yellow',
  command: '--info',
};

const LABELS = (Object.keys(RING_COLORS) as VimModeName[]).map(vimModeLabel);

const ringLooks = (ring: Locator, token: string) =>
  ring.evaluate((element, token) => {
    const probe = document.createElement('span');

    probe.style.color = `var(${token})`;
    document.body.append(probe);

    const expected = getComputedStyle(probe).color;
    const style = getComputedStyle(element);

    probe.remove();

    return { drawn: style.outlineStyle !== 'none', inModeColor: style.outlineColor === expected };
  }, token);

export const expectVimRing = async (ring: Locator, mode: VimModeName) => {
  await expect
    .poll(() => ringLooks(ring, RING_COLORS[mode]))
    .toEqual({ drawn: true, inModeColor: true });

  for (const label of LABELS) await expect(ring).not.toContainText(label);
};
