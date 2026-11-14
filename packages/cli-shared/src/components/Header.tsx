import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

type HeaderProps = {
  title: string;
  icon: ReactNode;
  color?: string;
};

export const Header = ({ icon, title, color: chosen }: HeaderProps) => {
  const hex = useHex();
  const color = chosen ?? hex.blue;

  return (
    <box flexDirection="row" alignItems="center" gap={2}>
      {icon && (
        <text attributes={TextAttributes.BOLD} fg={color}>
          {icon}
        </text>
      )}
      <text attributes={TextAttributes.BOLD} fg={color}>
        {title}
      </text>
    </box>
  );
};
