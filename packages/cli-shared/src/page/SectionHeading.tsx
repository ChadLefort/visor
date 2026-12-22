import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';

type SectionHeadingProps = { label: string; note?: string };

export const SectionHeading = ({ label, note }: SectionHeadingProps) => {
  const hex = useHex();

  return (
    <text wrapMode="none" fg={hex.text} attributes={TextAttributes.BOLD}>
      {label}
      <span fg={hex.muted} attributes={TextAttributes.NONE}>
        {note ? `  ${note}` : ''}
      </span>
    </text>
  );
};
