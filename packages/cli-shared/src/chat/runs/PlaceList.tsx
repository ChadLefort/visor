import { useToast } from '@visor/cli-shared/components/Toast';
import { Picker } from '@visor/cli-shared/popup/Picker';

type Place = { url: string; name: string; status: string; pickable: boolean };

type PlaceListProps = {
  title: string;
  about: string;
  note?: string;
  self?: Pick<Place, 'url' | 'name'>;
  others: readonly Place[];
  used?: string;
  leaving?: boolean;
  onPick: (instance?: string) => void;
  onLeave?: () => void;
};

const HERE = 'This computer';

export const PlaceList = ({
  title,
  about,
  note,
  self,
  others,
  used,
  leaving = false,
  onPick,
  onLeave,
}: PlaceListProps) => {
  const { toast } = useToast();

  const places = [
    ...(self
      ? [{ url: self.url, name: self.name, status: self.name === HERE ? '' : HERE, pickable: true }]
      : []),
    ...others,
  ];

  const here = self?.url;
  const current = used ?? here;

  return (
    <Picker
      title={title}
      about={about}
      note={note}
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
