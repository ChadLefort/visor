import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

type DockButtonProps = { label: string; keyed: boolean; held?: boolean; onPress: () => void };

export const DockButton = ({ label, keyed, held = false, onPress }: DockButtonProps) => {
  const hex = useHex();

  return (
    <text flexShrink={0} onMouseUp={press(onPress)}>
      {keyed && (
        <span fg={hex.blue} attributes={TextAttributes.BOLD}>
          {'ctrl+y  '}
        </span>
      )}
      <span fg={hex.panel} bg={held ? hex.muted : hex.primary} attributes={TextAttributes.BOLD}>
        {`  ${label}  `}
      </span>
    </text>
  );
};

export const DockFrame = ({ children }: { children: ReactNode }) => {
  const hex = useHex();

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      border={['top']}
      borderColor={hex.border}
      paddingX={1}
    >
      {children}
    </box>
  );
};

type DockSectionProps = {
  title: string;
  detail?: string;
  alert?: string;
  icon?: string;
  tone?: CliColor;
  button?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
};

export const DockSection = ({
  title,
  detail,
  alert,
  icon,
  tone = 'blue',
  button,
  open,
  onToggle,
  children,
}: DockSectionProps) => {
  const hex = useHex();

  return (
    <DockFrame>
      <box flexDirection="row" justifyContent="space-between" gap={2} onMouseUp={press(onToggle)}>
        <Line fg={hex[tone]}>
          <span fg={hex.blue}>{open ? '▾ ' : '▸ '}</span>
          {icon && `${icon}  `}
          {title}
          {detail && <span fg={hex.secondary}>{` · ${detail}`}</span>}
          {alert && (
            <span fg={hex.blue} attributes={TextAttributes.BOLD}>
              {` · ${alert}`}
            </span>
          )}
        </Line>
        {button}
      </box>
      {open && children}
    </DockFrame>
  );
};
