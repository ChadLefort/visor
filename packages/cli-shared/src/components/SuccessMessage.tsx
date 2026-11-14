import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

type SuccessMessageProps = {
  message: string;
};

export const SuccessMessage = ({ message }: SuccessMessageProps) => {
  const hex = useHex();

  return (
    <text fg={hex.success} attributes={TextAttributes.BOLD}>
      {icons.success} {message}
    </text>
  );
};
