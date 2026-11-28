import type { HomeWeatherShows } from '@visor/shared/home-cards';
import type { HomeCardPreset } from '@visor/shared/home-grid';
import { viewById, type ViewId } from '@visor/shared/views';
import { Button } from '@visor/ui/controls';
import { ChevronDown, Trash2 } from 'lucide-react';
import type { FC } from 'react';
import {
  Button as AriaButton,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
} from 'react-aria-components';

import { Segmented } from '~/web/settings/frame/Segmented';

import { type PlacedCard, presetOf } from './home-edit';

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

/** What the card settings change, each saved at once. */
export type CardChanges = {
  size: (preset: HomeCardPreset) => void;
  shows: (shows: HomeWeatherShows) => void;
  system: (system: string | undefined) => void;
  remove: () => void;
};

// Its presets, and its own size as a fourth while it's none of them.
const SizeField: FC<{ card: PlacedCard; onChange: CardChanges['size'] }> = ({ card, onChange }) => {
  const preset = presetOf(card);
  const options = preset ? SIZES : [...SIZES, { id: 'custom', label: 'Custom' } as const];

  return (
    <div className="se-stack">
      <span className="se-label">
        Size, {card.w} wide and {card.h} tall
      </span>
      <Segmented
        inline
        label="Size"
        options={options}
        value={preset ?? 'custom'}
        onChange={(id) => {
          if (id !== 'custom') onChange(id);
        }}
        disabled={false}
      />
    </div>
  );
};

type System = { id: string; name: string };

// The Beszel system a server card shows; unset is whichever Beszel lists first.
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
      selectedKey={card.system ?? ''}
      onSelectionChange={(key) => {
        const id = String(key ?? '');

        if (id !== (card.system ?? '')) onChange(id || undefined);
      }}
    >
      <Label className="se-label">System</Label>
      <AriaButton className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </AriaButton>
      <Popover className="popover">
        <ListBox items={items}>
          {(item) => <ListBoxItem id={item.id}>{item.name}</ListBoxItem>}
        </ListBox>
      </Popover>
    </Select>
  );
};

type CardSettingsProps = {
  card: PlacedCard;
  /** The view off that hides it from Home. */
  hidden: ViewId | undefined;
  systems: readonly System[];
  changes: CardChanges;
};

/** A card's size, what a weather card shows, a server card's system, and removing it. */
export const CardSettings: FC<CardSettingsProps> = ({ card, hidden, systems, changes }) => (
  <>
    <SizeField card={card} onChange={changes.size} />
    {card.kind === 'weather' && (
      <Segmented
        label="Shows"
        options={SHOWS}
        value={card.shows ?? 'now'}
        onChange={changes.shows}
        disabled={false}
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
