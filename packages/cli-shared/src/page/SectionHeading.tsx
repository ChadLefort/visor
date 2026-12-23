import { TextAttributes } from '@opentui/core';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import type { Paint } from '@visor/cli-shared/theme/colors';

export type HeadingLook = { label: string; icon: string; iconColor: Paint; note?: string };

export const SectionHeading = ({ label, icon, iconColor, note }: HeadingLook) => {
  const hex = useHex();

  return (
    <text wrapMode="none">
      <span fg={paint(hex, iconColor)} attributes={TextAttributes.BOLD}>
        {`${icon}  ${label}`}
      </span>
      {note && <span fg={hex.muted}>{`  ${note}`}</span>}
    </text>
  );
};
