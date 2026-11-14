import { useQuery } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { type FC, type KeyboardEvent, useState } from 'react';
import { Radio, RadioGroup } from 'react-aria-components';

import type { PlaceRow } from '../file-editor/file-opener';
import type { CallDirection } from '../lsp/calls';
import { codeKeys } from '../queries';
import { LocationPicker } from './LocationPicker';
import { useListedPlaces } from './useListedPlaces';

type CallPickerProps = {
  folder: string;
  name: string;
  /** Tells questions about different functions apart. */
  asked: string;
  find: (direction: CallDirection) => Promise<PlaceRow[]>;
  onOpen: (place: PlaceRow) => void;
  onClose: () => void;
};

const LABEL: Record<CallDirection, (name: string) => string> = {
  incoming: (name) => `Calls to ${name}`,
  outgoing: (name) => `Calls from ${name}`,
};

const EMPTY: Record<CallDirection, string> = {
  incoming: 'Nothing calls this.',
  outgoing: 'This calls nothing.',
};

const useListedCalls = ({ folder, asked, find }: CallPickerProps, direction: CallDirection) =>
  useListedPlaces(
    folder,
    useQuery({
      queryKey: [...codeKeys.calls(folder), asked, direction],
      queryFn: () => find(direction),
      gcTime: 0,
      retry: false,
    }),
  );

type DirectionsProps = { direction: CallDirection; onChange: (next: CallDirection) => void };

const Directions: FC<DirectionsProps> = ({ direction, onChange }) => (
  <div className="finder-header">
    <RadioGroup
      className="segmented"
      aria-label="Calls"
      orientation="horizontal"
      value={direction}
      onChange={(value) => onChange(value === 'outgoing' ? 'outgoing' : 'incoming')}
    >
      <Radio className="segment" value="incoming">
        Incoming
      </Radio>
      <Radio className="segment" value="outgoing">
        Outgoing
      </Radio>
    </RadioGroup>
    <kbd className="call-picker-key">Tab</kbd>
  </div>
);

/** What calls the function under the cursor and what it calls, with Tab going between the two. */
export const CallPicker: FC<CallPickerProps> = (props) => {
  const { folder, name, onOpen, onClose } = props;
  const [direction, setDirection] = useState<CallDirection>('incoming');
  const { places, pending, failure } = useListedCalls(props, direction);

  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.shiftKey) return;

    event.preventDefault();
    event.stopPropagation();
    setDirection(direction === 'incoming' ? 'outgoing' : 'incoming');
  };

  return (
    <div className="call-picker" onKeyDownCapture={onKeyDownCapture}>
      <LocationPicker
        folder={folder}
        label={LABEL[direction](name)}
        placeholder={`Filter ${direction} calls`}
        rows={places}
        empty={pending ? 'Finding calls…' : EMPTY[direction]}
        error={failure ? errorText(failure) : undefined}
        header={<Directions direction={direction} onChange={setDirection} />}
        onOpen={({ id }) => {
          const place = places.find((item) => item.id === id);

          if (place) onOpen(place);
        }}
        onClose={onClose}
      />
    </div>
  );
};
