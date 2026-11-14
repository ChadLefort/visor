import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { bulbColor } from '@visor/shared/frame-lights';
import type { CSSProperties, ReactNode } from 'react';

import type { View } from '../active/view';
import { runHomeCall } from '../data/actions';
import { useMinute } from '../time/clock';
import { Icon, type IconName } from '../ui/Icon';
import { CardIcon } from '../ui/OwnerIcon';
import { coverHasView } from './devices';
import {
  codeFor,
  coverIcon,
  hasSheet,
  isArmed,
  isOpen,
  lastedSince,
  lockCall,
  stateText,
  tint,
  unavailable,
} from './entity';
import { Switch } from './LightDetail';
import { useHomeCall } from './useHomeCall';

const ICONS: Partial<Record<FrameEntity['kind'], IconName>> = {
  light: 'bulb',
  switch: 'fan',
  fan: 'fan',
  lock: 'lock',
  media: 'speaker',
  scene: 'scene',
  sensor: 'gauge',
  binary_sensor: 'door',
  alarm: 'shield',
  person: 'user',
};

export type SmallProps = {
  entity: FrameEntity;
  /** The owner's icon for the card, over its kind's. */
  icon?: FrameIconName;
  tab: string;
  onView: (view: View) => void;
  /** A vacuum card's: its standard buttons instead of its routines. */
  controls?: boolean;
};

/**
 * The header every card shares: its icon in a 48 px box, the name level with the box's top and
 * its status just under it, left with it, both inside the box's height, or the name alone centred
 * on the box; and for a device with a screen of its own the chevron to it on the name's line.
 */
export const CardHead = ({
  glyph,
  name,
  status,
  warning = false,
  onDetail,
}: {
  glyph: ReactNode;
  name: string;
  /** What it's at, like "Locked" or "30%", or a node such as a sensor's reading. */
  status?: ReactNode;
  warning?: boolean;
  onDetail?: () => void;
}) => (
  // A name with no status centres on the icon box; with one, it sits at the box's top.
  <div className={status === undefined ? 'card-head is-alone' : 'card-head'}>
    {glyph}
    <span className="card-title-block">
      <span className="tile-name">{name}</span>
      {typeof status === 'string' ? (
        <span className={warning ? 'card-status is-warning' : 'card-status'}>{status}</span>
      ) : (
        status
      )}
    </span>
    {onDetail && (
      <button
        type="button"
        className="card-more"
        aria-label={`${name} settings`}
        onClick={onDetail}
      >
        <Icon name="forward" size={20} />
      </button>
    )}
  </div>
);

/** Opens the entity's sheet over the tab, for the kinds that have one. */
const sheetOpener = ({ entity, tab, onView }: Pick<SmallProps, 'entity' | 'tab' | 'onView'>) =>
  hasSheet(entity) ? () => onView({ tab, sheet: entity.id }) : undefined;

const iconStyle = (color: string | undefined): CSSProperties | undefined =>
  color ? { color, background: tint(color, 0.14) } : undefined;

/** A switch, fan or light that doesn't dim: a toggle flips it at once, put back if refused. */
export const ToggleCard = ({ entity, icon, tab, onView }: SmallProps) => {
  const { state, toggle } = useHomeCall(entity);
  const on = state === 'on';
  const light = entity.kind === 'light';
  const color = on && light ? bulbColor(entity) : undefined;

  return (
    <div className={on ? 'tile small-card is-on' : 'tile small-card'}>
      <CardHead
        glyph={
          <span
            className={on && !light ? 'tile-icon is-accent' : 'tile-icon'}
            style={iconStyle(color)}
          >
            <CardIcon owner={icon} name={ICONS[entity.kind] ?? 'bulb'} />
          </span>
        }
        name={entity.name}
        status={stateText({ ...entity, state })}
        onDetail={
          light
            ? () => onView({ tab, detail: { kind: 'light', id: entity.id } })
            : sheetOpener({ entity, tab, onView })
        }
      />
      <div className="card-control is-end">
        <Switch on={on} label={entity.name} disabled={unavailable(entity)} onToggle={toggle} />
      </div>
    </div>
  );
};

/** A control button under a card's header. */
export const Action = ({
  label,
  disabled,
  primary = false,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  primary?: boolean;
  onPress: () => void;
}) => (
  <button
    type="button"
    className={primary ? 'card-action is-primary' : 'card-action'}
    disabled={disabled}
    onClick={onPress}
  >
    {label}
  </button>
);

/**
 * A cover's buttons, as Home Assistant's cover card has them: up, stop when it can stop partway,
 * and down, each a box like the header's icon, always there whatever its state.
 */
const CoverButtons = ({
  entity,
  send,
}: {
  entity: FrameEntity;
  send: (service: FrameHomeCall['service']) => void;
}) => (
  <>
    <SquareButton label="Open" glyph="arrowUp" onPress={() => send('open_cover')} />
    {entity.canStop && (
      <SquareButton label="Stop" glyph="stop" onPress={() => send('stop_cover')} />
    )}
    <SquareButton label="Close" glyph="arrowDown" onPress={() => send('close_cover')} />
  </>
);

/** A control as a box like the header's icon: a cover's up, stop and down, a vacuum's buttons. */
export const SquareButton = ({
  label,
  glyph,
  disabled,
  onPress,
}: {
  label: string;
  glyph: IconName;
  disabled?: boolean;
  onPress: () => void;
}) => (
  <button
    type="button"
    className="cover-button"
    aria-label={label}
    disabled={disabled}
    onClick={onPress}
  >
    <span className="cover-box">
      <Icon name={glyph} />
    </span>
  </button>
);

/**
 * A lock or a cover. A lock: Lock or Unlock, which Visor asks about first. A cover: up, stop when
 * it can stop partway, and down, every one there whatever its state, since a template cover only
 * guesses it; a sensitive one's opening is asked about first. Neither changes ahead of Home
 * Assistant. A lock's arrow opens its screen, and a cover's when it reports where it is or its tilt.
 */
export const SecureCard = ({ entity, icon, tab, onView }: SmallProps) => {
  const { send } = useHomeCall(entity);
  const open = isOpen(entity);
  const lock = entity.kind === 'lock';

  const kindIcon: IconName = lock ? (open ? 'unlock' : 'lock') : coverIcon(entity);

  return (
    <div className={open ? 'tile small-card is-alert' : 'tile small-card'}>
      <CardHead
        glyph={
          <span className={open ? 'tile-icon is-warning' : 'tile-icon'}>
            <CardIcon owner={icon} name={kindIcon} />
          </span>
        }
        name={entity.name}
        status={stateText(entity)}
        warning={open}
        onDetail={
          // One way in per cover: a garage door's sheet, else the screen of a cover that reports
          // where it is.
          hasSheet(entity)
            ? sheetOpener({ entity, tab, onView })
            : lock || coverHasView(entity)
              ? () => onView({ tab, detail: { kind: lock ? 'lock' : 'cover', id: entity.id } })
              : undefined
        }
      />
      <div className={lock ? 'card-control' : 'card-control is-cover'}>
        {lock ? (
          <Action
            label={entity.state === 'locked' ? 'Unlock' : 'Lock'}
            disabled={unavailable(entity)}
            primary
            onPress={() => void send(lockCall(entity))}
          />
        ) : (
          <CoverButtons
            entity={entity}
            send={(service) => void send({ entity: entity.id, service })}
          />
        )}
      </div>
    </div>
  );
};

/** A speaker in a small card: what it's doing, and what's playing with play or pause at the right. */
export const MediaCard = ({ entity, icon, tab, onView }: SmallProps) => {
  const { state, send } = useHomeCall(entity);
  const playing = state === 'playing';

  return (
    <div className={playing ? 'tile small-card is-on' : 'tile small-card'}>
      <CardHead
        glyph={
          <span className={playing ? 'tile-icon is-accent' : 'tile-icon'}>
            <CardIcon owner={icon} name="speaker" />
          </span>
        }
        name={entity.name}
        status={stateText({ ...entity, state, mediaTitle: undefined })}
        onDetail={() => onView({ tab, detail: { kind: 'media', id: entity.id } })}
      />
      <div className="card-control is-end">
        {entity.mediaTitle && <span className="media-title">{entity.mediaTitle}</span>}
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
      </div>
    </div>
  );
};

/** A scene: Run sets it; its arrow shows what it sets. */
export const SceneCard = ({ entity, icon, tab, onView }: SmallProps) => (
  <div className="tile small-card">
    <CardHead
      glyph={
        <span className="tile-icon">
          <CardIcon owner={icon} name="scene" />
        </span>
      }
      name={entity.name}
      onDetail={sheetOpener({ entity, tab, onView })}
    />
    <div className="card-control">
      <Action
        label="Run"
        primary
        onPress={() => void runHomeCall({ entity: entity.id, service: 'turn_on' }, entity.name)}
      />
    </div>
  </div>
);

/** A door's state, or a reading without a graph: its status under the name, and a door's arrow. */
export const ReadingCard = ({
  entity,
  icon,
  glyph = ICONS[entity.kind] ?? 'gauge',
  value,
  onDetail,
}: Pick<SmallProps, 'entity' | 'icon'> & {
  glyph?: IconName;
  value: string;
  onDetail?: () => void;
}) => (
  <div className="tile small-card reading-card">
    <CardHead
      glyph={
        <span className="tile-icon">
          <CardIcon owner={icon} name={glyph} />
        </span>
      }
      name={entity.name}
      status={value}
      onDetail={onDetail}
    />
  </div>
);

/** A door sensor: open or closed under the name. */
export const DoorCard = (props: SmallProps) => (
  <ReadingCard {...props} value={stateText(props.entity)} onDetail={sheetOpener(props)} />
);

/**
 * A person: where they are, and since when from four cells wide, where it fits beside the arrow: for
 * how long or since a time today, not since a time with its day, which the sheet says.
 */
export const PersonCard = (props: SmallProps & { size: { w: number } }) => {
  const minute = useMinute();
  const { entity, size } = props;
  const since = entity.since === undefined ? undefined : new Date(entity.since);

  const fits =
    since !== undefined &&
    (minute - since.getTime() < 3_600_000 ||
      since.toDateString() === new Date(minute).toDateString());

  const lasted = size.w >= 4 && fits ? lastedSince(entity, entity.state, minute) : undefined;

  return (
    <ReadingCard {...props} value={lasted ?? stateText(entity)} onDetail={sheetOpener(props)} />
  );
};

/**
 * An alarm: while disarmed, its first two ways to arm (one under four cells wide), else Disarm,
 * which Visor asks about first. When the call wants a code, the button opens the sheet and its
 * keypad instead.
 */
export const AlarmCard = ({
  entity,
  icon,
  tab,
  onView,
  size,
}: SmallProps & { size: { w: number } }) => {
  const armed = isArmed(entity);
  const triggered = entity.state === 'triggered';
  const open = () => onView({ tab, sheet: entity.id });

  const press = (service: FrameHomeCall['service']) => {
    if (codeFor(entity, !armed)) open();
    else void runHomeCall({ entity: entity.id, service }, entity.name);
  };

  return (
    <div className={triggered ? 'tile small-card is-alert' : 'tile small-card'}>
      <CardHead
        glyph={
          <span
            className={
              triggered ? 'tile-icon is-warning' : armed ? 'tile-icon is-accent' : 'tile-icon'
            }
          >
            <CardIcon owner={icon} name={armed ? 'shieldCheck' : 'shield'} />
          </span>
        }
        name={entity.name}
        status={stateText(entity)}
        warning={triggered}
        onDetail={open}
      />
      <div className="card-control">
        {armed ? (
          <Action
            label="Disarm"
            primary
            disabled={unavailable(entity)}
            onPress={() => press('alarm_disarm')}
          />
        ) : (
          (entity.armModes ?? [])
            .slice(0, size.w >= 4 ? 2 : 1)
            .map((mode) => (
              <Action
                key={mode}
                label={`Arm ${mode}`}
                disabled={unavailable(entity)}
                onPress={() => press(`alarm_arm_${mode}`)}
              />
            ))
        )}
      </div>
    </div>
  );
};
