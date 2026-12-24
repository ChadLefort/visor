import { RowName } from '@visor/cli-shared/page/RowName';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

type SwitchRowProps = { label: string; on: boolean };

export const SwitchRow = ({ label, on }: SwitchRowProps) => {
  const hex = useHex();

  return (
    <RowName
      icon={on ? icons.switchOn : icons.switchOff}
      color={on ? hex.success : hex.muted}
      label={label}
      rest={on ? 'On' : 'Off'}
    />
  );
};
