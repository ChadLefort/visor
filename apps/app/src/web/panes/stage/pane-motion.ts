import { leaves } from '@visor/shared/panes/pane-tree';
import { PANEL_TIMING, prefersReducedMotion } from '@visor/ui/controls/disclosure-motion';

import { paneWindow } from '../window/pane-window';
import { paneElement, paneMain } from './split-state';

const MOTION = 'pane-glide';

// oxlint-disable-next-line visor/comments -- display: contents draws no box
const boxOf = (id: string) => {
  const pane = paneElement(id);

  return pane?.offsetParent ? pane : paneMain(id);
};

const shownPanes = () => {
  const { split, home } = paneWindow.getState();

  if (!split) return [home];

  const { root, maximized } = split.layout;

  return maximized ? [maximized] : leaves(root);
};

const inset = (...edges: [number, number, number, number]) =>
  `inset(${edges.map((edge) => `${Math.max(0, edge)}px`).join(' ')} round var(--radius-lg))`;

const framesOf = (from: DOMRect, to: DOMRect): Keyframe[] | undefined => {
  const [x, y] = [from.x - to.x, from.y - to.y];
  const [right, bottom] = [to.right - from.right, to.bottom - from.bottom];
  const inside = x >= -1 && y >= -1 && right >= -1 && bottom >= -1;
  const end = inset(0, 0, to.bottom - innerHeight, 0);

  if (inside) {
    return x + y + right + bottom > 1
      ? [{ clipPath: inset(y, right, bottom, x) }, { clipPath: end }]
      : undefined;
  }

  return Math.abs(x) + Math.abs(y) > 1
    ? [
        {
          translate: `${x}px ${y}px`,
          clipPath: inset(0, to.width - from.width, to.height - from.height, 0),
        },
        { translate: '0 0', clipPath: end },
      ]
    : undefined;
};

// oxlint-disable-next-line visor/comments -- a terminal resizes its shell with its box, so a pane takes its new size at once
export const glide = (change: () => void) => {
  if (prefersReducedMotion()) {
    change();

    return;
  }

  const before = shownPanes().map((id) => ({ id, from: boxOf(id)?.getBoundingClientRect() }));

  change();
  requestAnimationFrame(() => {
    const shown = shownPanes();

    for (const { id, from } of before) {
      const box = shown.includes(id) ? boxOf(id) : undefined;

      if (!box || !from) continue;

      for (const animation of box.getAnimations()) {
        if (animation.id === MOTION) animation.cancel();
      }

      const frames = framesOf(from, box.getBoundingClientRect());

      if (frames) box.animate(frames, { ...PANEL_TIMING, id: MOTION });
    }
  });
};
