import { selectionColor, usePaneFocused } from '@visor/cli-shared/app/focus';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

type FocusableCardProps = {
  isFocused: boolean;
  borderColor?: string;
  flexDirection?: 'row' | 'column';
  gap?: number;
  paddingX?: number;
  paddingY?: number;
  justifyContent?:
    'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around' | 'space-evenly';
  children: ReactNode;
};

export const FocusableCard = ({
  isFocused,
  borderColor,
  flexDirection = 'column',
  gap,
  paddingX = 1,
  paddingY,
  justifyContent,
  children,
}: FocusableCardProps) => {
  const hex = useHex();

  const active = usePaneFocused();

  return (
    <box
      flexDirection={flexDirection}
      flexGrow={1}
      borderStyle="rounded"
      borderColor={isFocused ? selectionColor(hex, active) : (borderColor ?? hex.borderMuted)}
      backgroundColor={isFocused && active ? hex.focusBg : undefined}
      paddingX={paddingX}
      paddingY={paddingY}
      gap={gap}
      justifyContent={justifyContent}
    >
      {children}
    </box>
  );
};
