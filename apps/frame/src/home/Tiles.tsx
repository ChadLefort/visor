import type { FrameEntity } from '@visor/shared/frame';
import { type CardSize, climateVariant, lightVariant } from '@visor/shared/frame-cards';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { dimmable } from '@visor/shared/frame-lights';

import type { View } from '../active/view';
import { ClimateDial } from '../cards/ClimateDial';
import { ClimateSmall } from '../cards/ClimateSmall';
import { LightBarCard } from '../cards/LightBarCard';
import { LightSliderCard } from '../cards/LightSliderCard';
import { SensorCard } from '../cards/SensorCard';
import { Icon } from '../ui/Icon';
import { CardIcon } from '../ui/OwnerIcon';
import { climateReading, climateStatus } from './climate';
import { stateText, TOGGLES } from './entity';
import { FanCard } from './FanCard';
import {
  AlarmCard,
  DoorCard,
  MediaCard,
  PersonCard,
  ReadingCard,
  SceneCard,
  SecureCard,
  ToggleCard,
} from './SmallCards';
import { useClimateTarget } from './useClimateTarget';
import { useHomeCall } from './useHomeCall';
import { VacuumCard } from './VacuumCard';

import './home.css';

type TileProps = {
  entity: FrameEntity;
  /** The owner's icon for the card, over its kind's. */
  icon?: FrameIconName;
  /** The card's size in cells, which picks what it shows. */
  size: CardSize;
  /** The tab it's on, which a detail screen goes back to. */
  tab: string;
  onView: (view: View) => void;
  /** A vacuum card's: its standard buttons instead of its routines. */
  controls?: boolean;
  /** A light card's quick brightness steps. */
  steps: readonly number[];
};

/** The tile's classes: in a row when it's wide enough, and its state's. */
const tileClass = (row: boolean, ...states: (string | false | undefined)[]) =>
  ['tile', row && 'is-row', ...states.filter(Boolean)].join(' ');

/** A wide thermostat: what it's doing in its colors, the room's reading, and the target's steps. */
const ClimateRow = ({ entity, icon, tab, onView }: TileProps) => {
  const { send } = useHomeCall(entity);
  const { target, nudge } = useClimateTarget(entity, send);
  const status = climateStatus(entity);
  const reading = climateReading(entity);
  const off = target === undefined || status.icon === 'power';

  return (
    <div className={tileClass(true, 'is-on', 'is-split')}>
      <div className="tile-head">
        <span className={`tile-icon is-${status.tone}`}>
          <CardIcon owner={icon} name={status.icon} />
        </span>
        <button
          type="button"
          className="tile-link"
          onClick={() => onView({ tab, detail: { kind: 'climate', id: entity.id } })}
        >
          <span className="tile-name">{entity.name}</span>
          <span className="tile-state">{status.text}</span>
          {reading && <span className="tile-state">{reading}</span>}
        </button>
      </div>
      <div className="tile-controls">
        <button
          type="button"
          className="round"
          aria-label="Lower target"
          disabled={off}
          onClick={() => nudge(-1)}
        >
          <Icon name="minus" size={22} />
        </button>
        <span className="tile-target">{target === undefined ? '' : `${target}°`}</span>
        <button
          type="button"
          className="round"
          aria-label="Raise target"
          disabled={off}
          onClick={() => nudge(1)}
        >
          <Icon name="plus" size={22} />
        </button>
      </div>
    </div>
  );
};

/** A speaker six wide or more: what's playing and previous, play or pause, and next. */
const MediaTile = ({
  entity,
  icon,
  size,
  tab,
  onView,
}: Pick<TileProps, 'entity' | 'icon' | 'size' | 'tab' | 'onView'>) => {
  const { state, send } = useHomeCall(entity);
  const playing = state === 'playing';

  return (
    <div
      className={tileClass(size.w >= 6, playing && 'is-on', 'is-split', size.h < 3 && 'is-short')}
    >
      <div className="tile-head">
        <span className={playing ? 'tile-icon is-accent' : 'tile-icon'}>
          <CardIcon owner={icon} name="speaker" />
        </span>
        <div className="tile-text">
          <span className="tile-name">{entity.name}</span>
          <span className="tile-state">{stateText({ ...entity, state })}</span>
        </div>
        <button
          type="button"
          className="card-more is-inline"
          aria-label={`${entity.name} settings`}
          onClick={() => onView({ tab, detail: { kind: 'media', id: entity.id } })}
        >
          <Icon name="forward" size={20} />
        </button>
      </div>
      <div className="tile-controls">
        <button
          type="button"
          className="round"
          aria-label="Previous"
          onClick={() => void send({ entity: entity.id, service: 'media_previous_track' })}
        >
          <Icon name="previous" size={20} />
        </button>
        <button
          type="button"
          className="round is-primary"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() =>
            void send(
              { entity: entity.id, service: 'media_play_pause' },
              playing ? 'paused' : 'playing',
            )
          }
        >
          <Icon name={playing ? 'pause' : 'play'} size={22} />
        </button>
        <button
          type="button"
          className="round"
          aria-label="Next"
          onClick={() => void send({ entity: entity.id, service: 'media_next_track' })}
        >
          <Icon name="next" size={20} />
        </button>
      </div>
    </div>
  );
};

/** A thermostat by its size: the number, a row with its steps, or the dial. */
const ClimateCard = (props: TileProps) => {
  const variant = climateVariant(props.size);

  if (variant === 'dial') return <ClimateDial {...props} />;

  return variant === 'row' ? <ClimateRow {...props} /> : <ClimateSmall {...props} />;
};

/** A light: the tall bar from four rows high; small, the track when it dims, else a toggle. */
const LightCard = (props: TileProps) => {
  if (lightVariant(props.size) === 'bar') return <LightBarCard {...props} />;

  return dimmable(props.entity) ? <LightSliderCard {...props} /> : <ToggleCard {...props} />;
};

/**
 * The card for one pinned entity, by its kind, drawing what its size allows: a thermostat is a
 * number, a row with its steps or the dial; a light grows its brightness bar; a sensor its graph.
 * The small ones share the light card's header, with their one control under it.
 */
export const Tile = (props: TileProps) => {
  const { entity, size } = props;

  switch (entity.kind) {
    case 'light':
      return <LightCard {...props} />;
    case 'climate':
      return <ClimateCard {...props} />;
    case 'lock':
    case 'cover':
      return <SecureCard {...props} />;
    case 'media':
      return size.w >= 6 ? <MediaTile {...props} /> : <MediaCard {...props} />;
    case 'fan':
      return <FanCard {...props} />;
    case 'scene':
      return <SceneCard {...props} />;
    case 'sensor':
      return <SensorCard {...props} />;
    case 'vacuum':
      return <VacuumCard {...props} />;
    case 'binary_sensor':
      return <DoorCard {...props} />;
    case 'alarm':
      return <AlarmCard {...props} />;
    case 'person':
      return <PersonCard {...props} />;
    default:
      return TOGGLES.has(entity.kind) ? (
        <ToggleCard {...props} />
      ) : (
        <ReadingCard {...props} value={stateText(entity)} />
      );
  }
};
