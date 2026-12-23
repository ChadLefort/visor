import { Picker } from '@visor/cli-shared/popup/Picker';

import { useChat } from '../screen/store';
import type { Earlier } from './EarlierMessages';
import type { Turn } from './useTurns';

type TurnPickerProps = {
  turns: readonly Turn[];
  earlier?: Earlier;
  onPick: (id: string) => void;
};

export const TurnPicker = ({ turns, earlier, onPick }: TurnPickerProps) => (
  <Picker
    title="Turns"
    about="Enter goes to one"
    wide
    initial={useChat((state) => state.target)}
    empty="No turns yet."
    items={[
      ...(earlier?.more
        ? [{ id: 'earlier', label: 'Show earlier messages', run: earlier.show }]
        : []),
      ...turns.map(({ id, label }) => ({ id, label, run: () => onPick(id) })),
    ]}
  />
);
