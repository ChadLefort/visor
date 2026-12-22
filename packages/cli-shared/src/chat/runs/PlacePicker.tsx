import { useToast } from '@visor/cli-shared/components/Toast';

import { Picker } from '../palette/Picker';
import { useInstances } from './useInstances';

type PlacePickerProps = {
  title: string;
  about: string;
  project?: string;
  used?: string;
  leaving?: boolean;
  onPick: (instance?: string) => void;
  onLeave?: () => void;
};

export const PlacePicker = ({
  title,
  about,
  project,
  used,
  leaving = false,
  onPick,
  onLeave,
}: PlacePickerProps) => {
  const { toast } = useToast();
  const { self, others } = useInstances(project);

  const places = [
    ...(self ? [{ url: self.url, name: self.name, status: 'This computer', pickable: true }] : []),
    ...others,
  ];

  const here = self?.url;
  const current = used ?? here;

  return (
    <Picker
      title={title}
      about={about}
      searchable={false}
      initial={current}
      empty="No other Visor is linked to this one."
      onLeave={onLeave}
      items={places
        .filter(({ url }) => !leaving || url !== current)
        .map(({ url, name, status, pickable }) => ({
          id: url,
          label: name,
          detail: status,
          current: leaving ? undefined : url === current,
          run: () => {
            if (pickable) onPick(url === here && !leaving ? undefined : url);
            else toast(`${name}: ${status}`, 'info');
          },
        }))}
    />
  );
};
