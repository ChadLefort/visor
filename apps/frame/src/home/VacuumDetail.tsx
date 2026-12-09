import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame/frame';
import type { FrameVacuumMap } from '@visor/shared/frame/frame-vacuum';
import {
  shownVacuumOptions,
  vacuumOptionLabel,
  vacuumPhase,
  vacuumStatus,
} from '@visor/shared/frame/frame-vacuum-text';
import type { FrameVacuumPhase } from '@visor/shared/frame/frame-vacuum-text';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { Choices } from './Choices';
import { DetailHeader } from './DetailHeader';
import { unavailable } from './entity';
import { Robot } from './Robot';
import { useAreaName } from './useAreaName';
import { useHomeCall } from './useHomeCall';
import { useVacuumMap } from './useVacuumMap';
import { RoutineButton } from './VacuumCard';
import { VacuumMap } from './VacuumMap';
import type { Zone } from './VacuumMap';
import { VacuumUpkeep } from './VacuumUpkeep';

const CHOICE_WIDTH = 456;

type Send = (
  service: FrameHomeCall['service'],
  data?: FrameHomeCall['data'],
  optimistic?: string,
) => void;

type Target = { kind: 'rooms'; picked: readonly string[] } | { kind: 'zone'; zone?: Zone };

type RoomsProps = {
  phase: FrameVacuumPhase;
  rooms: NonNullable<FrameEntity['rooms']>;
  map: FrameVacuumMap | undefined;
  picked: readonly string[];
  onPick: (picked: readonly string[]) => void;
  drawing: { zone?: Zone } | undefined;
  onDrawing: (drawing: { zone?: Zone } | undefined) => void;
};

const RoomActions = ({ rooms, picked, onPick, drawing, onDrawing }: RoomsProps) =>
  drawing ? (
    <div className="vacuum-room-actions">
      <span>{drawing.zone ? 'Area marked' : 'Drag across the map to mark an area'}</span>
      <button
        type="button"
        className="card-action"
        disabled={!drawing.zone}
        onClick={() => onDrawing({})}
      >
        Clear
      </button>
    </div>
  ) : (
    <div className="vacuum-room-actions">
      <span>{picked.length ? `${picked.length} picked` : 'Pick rooms to clean only those'}</span>
      <button
        type="button"
        className="card-action"
        onClick={() => onPick(rooms.map(({ id }) => id))}
      >
        Pick all
      </button>
      <button
        type="button"
        className="card-action"
        disabled={!picked.length}
        onClick={() => onPick([])}
      >
        Clear
      </button>
    </div>
  );

const Rooms = (props: RoomsProps) => {
  const { phase, rooms, map, picked, onPick, drawing, onDrawing } = props;

  return (
    <section className="vacuum-rooms-section" aria-labelledby="vacuum-rooms">
      <div className="vacuum-heading-row">
        <h2 id="vacuum-rooms" className="vacuum-heading">
          {drawing ? 'Area' : 'Rooms'}
        </h2>
        {map?.zones ? (
          <button
            type="button"
            className="card-action"
            onClick={() => onDrawing(drawing ? undefined : {})}
          >
            {drawing ? 'Pick rooms' : 'Draw an area'}
          </button>
        ) : null}
      </div>
      <VacuumMap
        map={map}
        phase={phase}
        picked={picked}
        onPick={onPick}
        {...(drawing
          ? {
              drawing: {
                zone: drawing.zone,
                onZone: (zone?: Zone) => onDrawing(zone ? { zone } : {}),
              },
            }
          : {})}
        fallback={<RoomButtons rooms={rooms} picked={picked} onPick={onPick} />}
      />
      <RoomActions {...props} />
    </section>
  );
};

const RoomButtons = ({
  rooms,
  picked,
  onPick,
}: {
  rooms: NonNullable<FrameEntity['rooms']>;
  picked: readonly string[];
  onPick: (picked: readonly string[]) => void;
}) => (
  <div className="vacuum-rooms" role="group" aria-labelledby="vacuum-rooms">
    {rooms.map((room) => {
      const on = picked.includes(room.id);

      return (
        <button
          key={room.id}
          type="button"
          className={on ? 'vacuum-room is-on' : 'vacuum-room'}
          aria-pressed={on}
          onClick={() => onPick(on ? picked.filter((id) => id !== room.id) : [...picked, room.id])}
        >
          {room.name}
        </button>
      );
    })}
  </div>
);

const cleanPress = (target: Target, send: Send) => {
  if (target.kind === 'zone' && target.zone) {
    const zone = target.zone;

    return { label: 'Clean this area', press: () => send('clean_zone', { zone }, 'cleaning') };
  }

  const picked = target.kind === 'rooms' ? target.picked : [];

  if (!picked.length) {
    return { label: 'Clean everywhere', press: () => send('start', undefined, 'cleaning') };
  }

  return {
    label: `Clean ${picked.length === 1 ? '1 room' : `${picked.length} rooms`}`,
    press: () => send('clean_area', { areas: [...picked] }, 'cleaning'),
  };
};

const Actions = ({
  phase,
  target,
  disabled,
  send,
}: {
  phase: FrameVacuumPhase;
  target: Target;
  disabled: boolean;
  send: Send;
}) => {
  const working = phase === 'cleaning' || phase === 'home';
  const stopped = phase === 'paused' || phase === 'needs';

  const primary = working
    ? { label: 'Pause', press: () => send('pause', undefined, 'paused') }
    : stopped
      ? { label: 'Resume', press: () => send('start', undefined, 'cleaning') }
      : cleanPress(target, send);

  return (
    <div className="vacuum-actions">
      <button
        type="button"
        className="card-action is-primary"
        disabled={disabled}
        onClick={primary.press}
      >
        {primary.label}
      </button>
      <button
        type="button"
        className="card-action"
        disabled={disabled || phase === 'docked'}
        onClick={() => send('return_to_base', undefined, 'returning')}
      >
        Dock
      </button>
    </div>
  );
};

const Routines = ({ entity }: { entity: FrameEntity }) =>
  entity.routines ? (
    <section aria-labelledby="vacuum-routines" className="detail-section">
      <h2 id="vacuum-routines">Routines</h2>
      <div className="vacuum-routines">
        {entity.routines.map((routine) => (
          <RoutineButton
            key={routine.id}
            entity={entity}
            routine={routine}
            className="vacuum-routine"
          />
        ))}
      </div>
    </section>
  ) : null;

export const VacuumDetail = ({ entity, onBack }: { entity: FrameEntity; onBack: () => void }) => {
  const [upkeep, setUpkeep] = useState(false);
  const area = useAreaName(entity.area);

  if (upkeep) return <VacuumUpkeep entity={entity} onBack={() => setUpkeep(false)} />;

  return (
    <VacuumScreen entity={entity}>
      <DetailHeader title={entity.name} subtitle={area} onBack={onBack}>
        <button
          type="button"
          className="card-action vacuum-upkeep-open"
          onClick={() => setUpkeep(true)}
        >
          Upkeep
        </button>
      </DetailHeader>
    </VacuumScreen>
  );
};

const VacuumScreen = ({ entity, children }: { entity: FrameEntity; children: ReactNode }) => {
  const { state: shown, send: sendCall } = useHomeCall(entity);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [drawing, setDrawing] = useState<{ zone?: Zone }>();
  const map = useVacuumMap(entity);
  const phase = vacuumPhase(shown);
  const rooms = entity.rooms ?? [];
  const chosen = picked.filter((id) => rooms.some((room) => room.id === id));
  const drawn = map?.zones ? drawing : undefined;
  const target: Target = drawn ? { kind: 'zone', ...drawn } : { kind: 'rooms', picked: chosen };

  const send: Send = (service, data, optimistic) =>
    void sendCall({ entity: entity.id, service, ...(data ? { data } : {}) }, optimistic);

  return (
    <div className="detail">
      {children}
      <div className="detail-body">
        <div className="vacuum-main">
          {rooms.length ? (
            <Rooms
              phase={phase}
              rooms={rooms}
              map={map}
              picked={chosen}
              onPick={setPicked}
              drawing={drawn}
              onDrawing={setDrawing}
            />
          ) : (
            <div className="vacuum-hero">
              <Robot phase={phase} size={340} />
            </div>
          )}
          <Routines entity={entity} />
        </div>
        <aside className="climate-side vacuum-side">
          <div className="vacuum-settings">
            <div className="vacuum-now" aria-live="polite">
              {rooms.length > 0 && <Robot phase={phase} size={88} />}
              <span className="vacuum-status">{vacuumStatus(shown, entity.battery)}</span>
            </div>
            <Choices
              id="vacuum-suction"
              title="Suction"
              width={CHOICE_WIDTH}
              options={shownVacuumOptions(entity.fanSpeeds, entity.fanSpeed)}
              current={entity.fanSpeed}
              labelOf={vacuumOptionLabel}
              onPick={(mode) => send('set_fan_speed', { mode })}
            />
            {entity.choices?.map((choice) => (
              <Choices
                key={choice.id}
                id={`vacuum-${choice.id}`}
                title={choice.name}
                width={CHOICE_WIDTH}
                options={shownVacuumOptions(choice.options, choice.option)}
                current={choice.option}
                labelOf={vacuumOptionLabel}
                onPick={(mode) => send('select_option', { part: choice.id, mode })}
              />
            ))}
          </div>
          <Actions phase={phase} target={target} disabled={unavailable(entity)} send={send} />
        </aside>
      </div>
    </div>
  );
};
