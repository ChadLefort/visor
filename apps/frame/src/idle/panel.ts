import { panelLook } from '@visor/frame-shared/layout/cards';
import { FRAME_PANEL } from '@visor/frame-shared/wire/frame';
import { cssVars } from '@visor/shared/appearance/css-vars';
import type { CSSProperties } from 'react';

import { useLayout } from '../data/layout';

/**
 * The owner's panels over the photos, as the idle cards and the docked voice panel draw them: how
 * see-through (`--panel-opacity` and `--panel-strong`, for `widgets.css`'s ground under a panel)
 * and the blur behind, set only when the owner chose one, since a blur costs every paint under it.
 */
export const usePanelLook = () => {
  const layout = useLayout();

  const look = panelLook(
    layout.panelOpacity ?? FRAME_PANEL.opacity.default,
    layout.panelBlur ?? FRAME_PANEL.blur.default,
  );

  return {
    opacity: look.opacity,
    vars: cssVars({ '--panel-opacity': look.opacity, '--panel-strong': look.strong }),
    blur: (look.blur ? { backdropFilter: `blur(${look.blur}px)` } : {}) satisfies CSSProperties,
  };
};
