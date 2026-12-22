import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import type { PanelPlace } from '../screen/layout';

type SidePanelProps = {
  side: 'left' | 'right';
  place: PanelPlace;
  width: number;
  children: ReactNode;
};

export const SidePanel = ({ side, place, width, children }: SidePanelProps) => {
  const hex = useHex();

  if (place === 'hidden') return null;

  const over = place === 'over';

  return (
    <box
      key={place}
      {...(over ? { position: 'absolute', top: 0, [side]: 0, height: '100%', zIndex: 20 } : {})}
      width={width + 1}
      flexShrink={0}
      border={[side === 'left' ? 'right' : 'left']}
      borderColor={over ? hex.primary : hex.border}
      backgroundColor={hex.panel}
    >
      {children}
    </box>
  );
};
