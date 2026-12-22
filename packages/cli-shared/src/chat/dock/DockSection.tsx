import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

type DockSectionProps = {
  title: string;
  detail: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
};

export const DockSection = ({ title, detail, open, onToggle, children }: DockSectionProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      border={['top']}
      borderColor={hex.border}
      paddingX={1}
    >
      <text fg={hex.blue} onMouseUp={press(onToggle)}>
        {`${open ? '▾' : '▸'} ${title}`}
        <span fg={hex.secondary}>{` · ${detail}`}</span>
      </text>
      {open && children}
    </box>
  );
};
