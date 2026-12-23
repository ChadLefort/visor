import { Picker } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ReactNode } from 'react';

type RemovePickerProps = {
  title: string;
  note: string;
  label: string;
  choice?: { label: string; mark: ReactNode; run: () => void };
  remove?: () => void;
  onLeave: () => void;
};

export const RemovePicker = (props: RemovePickerProps) => {
  const { title, note, label, choice, remove, onLeave } = props;
  const hex = useHex();

  return (
    <Picker
      title={title}
      note={note}
      wide
      searchable={false}
      initial="cancel"
      empty=""
      onLeave={onLeave}
      items={[
        { id: 'cancel', label: 'Cancel', mark: icons.back, run: onLeave },
        ...(choice ? [{ id: 'runs', ...choice }] : []),
        ...(remove
          ? [
              {
                id: 'remove',
                label,
                mark: <span fg={hex.error}>{icons.trash}</span>,
                run: remove,
              },
            ]
          : []),
      ]}
    />
  );
};
