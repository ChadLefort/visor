import type { HomeWeatherShows } from '@visor/shared/home/home-cards';
import type { HomeCardPreset } from '@visor/shared/home/home-grid';
import { viewById } from '@visor/shared/navigation/views';
import type { ViewId } from '@visor/shared/navigation/views';
import { Segmented } from '@visor/ui/controls/Segmented';
import { SelectMenu } from '@visor/ui/controls/SelectMenu';
import { Trash2 } from 'lucide-react';
import type { FC } from 'react';
import { Button, Label, ListBoxItem, Select } from 'react-aria-components';

import { presetOf } from './home-edit';
import type { PlacedCard } from './home-edit';

const SIZES = [
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' },
] as const;

const SHOWS = [
  { id: 'now', label: 'Now' },
  { id: 'hourly', label: 'Hours' },
  { id: 'daily', label: 'Days' },
] as const satisfies readonly { id: HomeWeatherShows; label: string }[];

export type CardChanges = {
  size: (preset: HomeCardPreset) => void;
  shows: (shows: HomeWeatherShows) => void;
  system: (system: string | undefined) => void;
  remove: () => void;
};

const SizeField: FC<{ card: PlacedCard; onChange: CardChanges['size'] }> = ({ card, onChange }) => {
  const preset = presetOf(card);
  const options = preset ? SIZES : [...SIZES, { id: 'custom', label: 'Custom' } as const];

  return (
    <div className="se-stack">
      <span className="se-label">
        Size, {card.w} wide and {card.h} tall
      </span>
      <Segmented
        className="frame-segmented-inline"
        aria-label="Size"
        options={options}
        value={preset ?? 'custom'}
        onChange={(id) => {
          if (id !== 'custom') onChange(id);
        }}
      />
    </div>
  );
};

type System = { id: string; name: string };

const SystemField: FC<{
  card: PlacedCard;
  systems: readonly System[];
  onChange: CardChanges['system'];
}> = ({ card, systems, onChange }) => {
  const gone = card.system && !systems.some((system) => system.id === card.system);

  const items = [
    { id: '', name: 'First listed' },
    ...systems,
    ...(gone && card.system ? [{ id: card.system, name: 'Not in Beszel now' }] : []),
  ];

  return (
    <Select
      className="field"
      value={card.system ?? ''}
      onChange={(key) => {
        const id = String(key ?? '');

        if (id !== (card.system ?? '')) onChange(id || undefined);
      }}
    >
      <Label className="se-label">System</Label>
      <SelectMenu items={items}>
        {(item) => <ListBoxItem id={item.id}>{item.name}</ListBoxItem>}
      </SelectMenu>
    </Select>
  );
};

type CardSettingsProps = {
  card: PlacedCard;
  hidden: ViewId | undefined;
  systems: readonly System[];
  changes: CardChanges;
};

export const CardSettings: FC<CardSettingsProps> = ({ card, hidden, systems, changes }) => (
  <>
    <SizeField card={card} onChange={changes.size} />
    {card.kind === 'weather' && (
      <Segmented
        label="Shows"
        options={SHOWS}
        value={card.shows ?? 'now'}
        onChange={changes.shows}
      />
    )}
    {card.kind === 'server' && (
      <SystemField card={card} systems={systems} onChange={changes.system} />
    )}
    {hidden && (
      <p className="se-note">
        Hidden on Home while {viewById(hidden).title} is off. Turn it on under Settings, Sidebar.
      </p>
    )}
    <Button className="button button-quiet se-remove" onPress={changes.remove}>
      <Trash2 size={16} aria-hidden="true" />
      Remove from Home
    </Button>
  </>
);
