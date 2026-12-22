import { humanize } from '@visor/frame-shared/devices/entity-text';
import { FRAME_ALARM_CODE_MAX } from '@visor/frame-shared/wire/frame';
import type { FrameEntity } from '@visor/frame-shared/wire/frame';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { runHomeCall } from '../data/actions';
import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { Fact, ModalCard } from '../today/ItemModal';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/Icon';
import {
  codeFor,
  coverIcon,
  hasSheet,
  isArmed,
  isOpen,
  lastedSince,
  stateText,
  unavailable,
} from './entity';
import { Switch } from './LightDetail';
import { powerText } from './power';
import { useHomeCall } from './useHomeCall';

type SheetProps = { entity: FrameEntity; place: string | undefined; onClose: () => void };

const ICON_SIZE = 26;

const whenOf = (place: string | undefined, lasted: string | undefined, named = false) => {
  const after =
    lasted && place && !named ? lasted.charAt(0).toLowerCase() + lasted.slice(1) : lasted;

  return [place, after].filter(Boolean).join(', ');
};

// The sheets reuse Today's card and its classes; what's left is inline, as the frame's CSS is at its
// budget.
const BIG = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'var(--space-4)',
};

const STATE = { fontSize: 'calc(44px * var(--scale))', fontWeight: 300 };

const WARNING = { ...STATE, color: 'var(--warning)' };

const MUTED = { color: 'var(--muted)' };

const LIST = { margin: 0, padding: 0, listStyle: 'none' };

const GROW = { flex: 1 };

const Big = ({
  text,
  warning = false,
  children,
}: {
  text: string;
  warning?: boolean;
  children?: ReactNode;
}) => (
  <div style={BIG}>
    <span style={warning ? WARNING : STATE}>{text}</span>
    {children}
  </div>
);

const MainAction = ({
  label,
  glyph,
  primary = false,
  disabled,
  onPress,
}: {
  label: string;
  glyph?: IconName;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) => (
  <button
    type="button"
    className={primary ? 'button is-primary modal-action' : 'button modal-action'}
    disabled={disabled}
    onClick={onPress}
  >
    {glyph && <Icon name={glyph} size={22} />}
    {label}
  </button>
);

const SwitchSheet = ({ entity, place, onClose }: SheetProps) => {
  const minute = useMinute();
  const { state, toggle } = useHomeCall(entity);
  const on = state === 'on';

  return (
    <ModalCard
      icon={<Icon name="power" size={ICON_SIZE} />}
      tone={on ? 'accent' : undefined}
      title={entity.name}
      when={whenOf(place, lastedSince(entity, state, minute))}
      onClose={onClose}
    >
      <Big text={stateText({ ...entity, state })}>
        <Switch
          on={on}
          label={`${entity.name} power`}
          disabled={unavailable(entity)}
          onToggle={toggle}
        />
      </Big>
      {entity.power && <Fact label="Power now">{powerText(entity.power)}</Fact>}
    </ModalCard>
  );
};

const DoorSheet = ({ entity, place, onClose }: SheetProps) => {
  const minute = useMinute();
  const open = entity.state === 'on';

  return (
    <ModalCard
      icon={<Icon name="door" size={ICON_SIZE} />}
      tone={open ? 'warning' : undefined}
      title={entity.name}
      when={whenOf(place, lastedSince(entity, entity.state, minute))}
      onClose={onClose}
    >
      <Big text={stateText(entity)} warning={open} />
    </ModalCard>
  );
};

const SceneSheet = ({ entity, place, onClose }: SheetProps) => {
  const members = entity.members ?? [];
  const count = members.length === 1 ? '1 device' : `${members.length} devices`;

  return (
    <ModalCard
      icon={<Icon name="scene" size={ICON_SIZE} />}
      tone="accent"
      title={entity.name}
      when={whenOf(place, members.length ? `Scene, ${count}` : 'Scene')}
      onClose={onClose}
    >
      <MainAction
        label="Run"
        glyph="play"
        primary
        onPress={() => void runHomeCall({ entity: entity.id, service: 'turn_on' }, entity.name)}
      />
      {members.length > 0 && (
        <ul style={LIST} aria-label="In this scene">
          {members.map((member) => (
            <li key={member.id} className="modal-fact">
              <span className="modal-value" style={GROW}>
                {member.name}
              </span>
              <span className="modal-label">{humanize(member.state)}</span>
            </li>
          ))}
        </ul>
      )}
    </ModalCard>
  );
};

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const KEYS = { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' };

const Keypad = ({ code, onCode }: { code: string; onCode: (code: string) => void }) => (
  <>
    <Fact label="Code">{code ? '•'.repeat(code.length) : 'None yet'}</Fact>
    <div className="choices" style={KEYS}>
      {DIGITS.map((digit) => (
        <button
          key={digit}
          type="button"
          className="button"
          disabled={code.length >= FRAME_ALARM_CODE_MAX}
          onClick={() => onCode(code + digit)}
        >
          {digit}
        </button>
      ))}
      <button type="button" className="button" onClick={() => onCode('')}>
        Clear
      </button>
      <button
        type="button"
        className="button"
        disabled={code.length >= FRAME_ALARM_CODE_MAX}
        onClick={() => onCode(`${code}0`)}
      >
        0
      </button>
      <button
        type="button"
        className="button"
        aria-label="Erase a digit"
        onClick={() => onCode(code.slice(0, -1))}
      >
        <Icon name="back" size={22} />
      </button>
    </div>
  </>
);

const AlarmSheet = ({ entity, place, onClose }: SheetProps) => {
  const [code, setCode] = useState('');
  const armed = isArmed(entity);
  const wanted = codeFor(entity, !armed);
  const keypad = wanted === 'number';
  // A text code is one the frame can't type, so the call can't go.
  const ready = wanted === undefined || (keypad && code.length > 0);
  const off = unavailable(entity);

  const send = (
    service: 'alarm_disarm' | `alarm_arm_${'home' | 'away' | 'night' | 'vacation'}`,
  ) => {
    setCode('');
    void runHomeCall(
      { entity: entity.id, service, ...(keypad ? { data: { code } } : {}) },
      entity.name,
    );
  };

  return (
    <ModalCard
      icon={<Icon name={armed ? 'shieldCheck' : 'shield'} size={ICON_SIZE} />}
      tone={entity.state === 'triggered' ? 'warning' : armed ? 'accent' : undefined}
      title={entity.name}
      when={whenOf(place, stateText(entity))}
      onClose={onClose}
    >
      <div className="modal-footer">
        {armed ? (
          <MainAction
            label="Disarm"
            primary
            disabled={off || !ready}
            onPress={() => send('alarm_disarm')}
          />
        ) : (
          (entity.armModes ?? []).map((mode) => (
            <MainAction
              key={mode}
              label={`Arm ${mode}`}
              disabled={off || !ready}
              onPress={() => send(`alarm_arm_${mode}`)}
            />
          ))
        )}
      </div>
      {keypad && <Keypad code={code} onCode={setCode} />}
      {wanted === 'text' && (
        <Fact label="Code">Its code is text, which only Home Assistant can take.</Fact>
      )}
    </ModalCard>
  );
};

const GarageSheet = ({ entity, place, onClose }: SheetProps) => {
  const minute = useMinute();
  const open = isOpen(entity);
  const moving = entity.state === 'opening' || entity.state === 'closing';

  const cover = (service: 'open_cover' | 'close_cover' | 'stop_cover') =>
    void runHomeCall({ entity: entity.id, service }, entity.name);

  const both = !moving && entity.state !== 'open' && entity.state !== 'closed';

  return (
    <ModalCard
      icon={<Icon name={coverIcon(entity)} size={ICON_SIZE} />}
      tone={open ? 'warning' : undefined}
      title={entity.name}
      when={whenOf(place, lastedSince(entity, entity.state, minute))}
      onClose={onClose}
    >
      <div className="modal-footer">
        {moving && entity.canStop && (
          <MainAction label="Stop" glyph="stop" onPress={() => cover('stop_cover')} />
        )}
        {(both || entity.state === 'closed') && (
          <MainAction label="Open" glyph="arrowUp" onPress={() => cover('open_cover')} />
        )}
        {(both || entity.state === 'open') && (
          <MainAction label="Close" glyph="arrowDown" onPress={() => cover('close_cover')} />
        )}
      </div>
    </ModalCard>
  );
};

const PersonSheet = ({ entity, place, onClose }: SheetProps) => {
  const minute = useMinute();
  const home = entity.state === 'home';

  return (
    <ModalCard
      icon={<Icon name="user" size={ICON_SIZE} />}
      tone={home ? 'accent' : undefined}
      title={entity.name}
      when={whenOf(place, lastedSince(entity, entity.state, minute), true)}
      onClose={onClose}
    >
      <Big text={stateText(entity)}>
        <span style={MUTED}>
          <Icon name={home ? 'house' : 'mapPin'} size={40} />
        </span>
      </Big>
      {entity.battery !== undefined && (
        <Fact label="Phone">{`${Math.round(entity.battery)}% battery`}</Fact>
      )}
    </ModalCard>
  );
};

const Sheet = (props: SheetProps) => {
  switch (props.entity.kind) {
    case 'switch':
      return <SwitchSheet {...props} />;
    case 'binary_sensor':
      return <DoorSheet {...props} />;
    case 'scene':
      return <SceneSheet {...props} />;
    case 'alarm':
      return <AlarmSheet {...props} />;
    case 'cover':
      return <GarageSheet {...props} />;
    case 'person':
      return <PersonSheet {...props} />;
    default:
      return null;
  }
};

export const HomeSheet = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const home = useFrame('home');
  const entity = home?.entities.find((item) => item.id === id);

  if (!entity || !hasSheet(entity)) return null;

  const place = home?.areas.find((area) => area.id === entity.area)?.name;

  return <Sheet key={entity.id} entity={entity} place={place} onClose={onClose} />;
};
