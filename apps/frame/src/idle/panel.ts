import { panelLook } from '@visor/frame-shared/layout/cards';
import { FRAME_PANEL } from '@visor/frame-shared/wire/frame';
import { cssVars } from '@visor/shared/appearance/css-vars';
import type { CSSProperties } from 'react';

import { useLayout } from '../data/layout';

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
