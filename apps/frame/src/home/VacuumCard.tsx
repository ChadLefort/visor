import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';
import type { CardSize } from '@visor/shared/frame-cards';

import { runHomeCall } from '../data/actions';
import { CardIcon, OwnerIcon } from '../ui/OwnerIcon';
import { unavailable } from './entity';
import { Robot } from './Robot';
import { Action, CardHead, type SmallProps, SquareButton } from './SmallCards';
import { useHomeCall } from './useHomeCall';
import { type VacuumPhase, vacuumPhase, vacuumStatus } from './vacuum';

/** One of the vacuum's saved routines, which Home Assistant runs as a button press. */
export const RoutineButton = ({
  entity,
  routine,
  className = 'card-action has-icon',
  iconOnly = false,
}: {
  entity: FrameEntity;
  routine: NonNullable<FrameEntity['routines']>[number];
  className?: string;
  /** Just its icon, named by its label, on a card too narrow for the names; a routine with none keeps its name. */
  iconOnly?: boolean;
}) => (
  <button
    type="button"
    className={className}
    aria-label={iconOnly && routine.icon ? routine.name : undefined}
    disabled={unavailable(entity)}
    onClick={() =>
      void runHomeCall(
        { entity: entity.id, service: 'press', data: { part: routine.id } },
        routine.name,
      )
    }
  >
    {routine.icon && <OwnerIcon name={routine.icon} size={20} />}
    {iconOnly && routine.icon ? null : <span className="routine-name">{routine.name}</span>}
  </button>
);

const iconClass = (phase: VacuumPhase) => {
  if (phase === 'needs') return 'tile-icon is-warning';

  return phase === 'cleaning' || phase === 'home' ? 'tile-icon is-accent' : 'tile-icon';
};

type Call = (service: FrameHomeCall['service'], optimistic?: string) => void;

/** Its standard buttons, as Home Assistant's vacuum card has them: start or pause, stop, dock and locate. */
const Controls = ({
  entity,
  phase,
  call,
  narrow,
}: {
  entity: FrameEntity;
  phase: VacuumPhase;
  call: Call;
  /** Too narrow for four: Locate steps aside. */
  narrow: boolean;
}) => {
  const working = phase === 'cleaning' || phase === 'home';
  const off = unavailable(entity);

  return (
    <div className="card-control is-cover">
      <SquareButton
        label={working ? 'Pause' : phase === 'paused' || phase === 'needs' ? 'Resume' : 'Start'}
        glyph={working ? 'pause' : 'play'}
        disabled={off}
        onPress={() => (working ? call('pause', 'paused') : call('start', 'cleaning'))}
      />
      <SquareButton label="Stop" glyph="stop" disabled={off} onPress={() => call('stop', 'idle')} />
      <SquareButton
        label="Dock"
        glyph="house"
        disabled={off || phase === 'docked'}
        onPress={() => call('return_to_base', 'returning')}
      />
      {narrow ? null : (
        <SquareButton label="Locate" glyph="locate" disabled={off} onPress={() => call('locate')} />
      )}
    </div>
  );
};

/** Docked or idle with routines saved: it offers its first two. */
const offersRoutines = (entity: FrameEntity, phase: VacuumPhase) =>
  phase !== 'cleaning' &&
  phase !== 'home' &&
  phase !== 'paused' &&
  phase !== 'needs' &&
  Boolean(entity.routines?.length);

const Routines = ({ entity, iconOnly }: { entity: FrameEntity; iconOnly: boolean }) => (
  <div className="card-control">
    {entity.routines?.slice(0, 2).map((routine) => (
      <RoutineButton key={routine.id} entity={entity} routine={routine} iconOnly={iconOnly} />
    ))}
  </div>
);

// Its row by what it's doing: docked or idle, its first two routines, else Start and Dock; working,
// Pause and Dock; paused or stuck, Resume and Dock.
const Row = ({
  entity,
  phase,
  call,
  iconOnly,
}: {
  entity: FrameEntity;
  phase: VacuumPhase;
  call: Call;
  iconOnly: boolean;
}) => {
  const off = unavailable(entity);
  const working = phase === 'cleaning' || phase === 'home';
  const stopped = phase === 'paused' || phase === 'needs';

  if (offersRoutines(entity, phase)) return <Routines entity={entity} iconOnly={iconOnly} />;

  return (
    <div className="card-control">
      <Action
        label={working ? 'Pause' : stopped ? 'Resume' : 'Start'}
        primary
        disabled={off}
        onPress={() => (working ? call('pause', 'paused') : call('start', 'cleaning'))}
      />
      <Action
        label="Dock"
        disabled={off || phase === 'docked'}
        onPress={() => call('return_to_base', 'returning')}
      />
    </div>
  );
};

/**
 * A vacuum: what it's doing and its battery, then its row of routines or Start, Pause or Resume and
 * Dock, or with `controls` on, its standard buttons whatever it's doing. From three rows high it
 * has room for both, its standard buttons and its routines, the owner's pick first. While it
 * cleans, its icon is the robot at work. On a narrow card the battery and the routines' names step
 * aside.
 */
export const VacuumCard = ({
  entity,
  icon,
  tab,
  onView,
  controls = false,
  size,
}: SmallProps & { size?: CardSize }) => {
  const { state: shown, send } = useHomeCall(entity);
  const phase = vacuumPhase(shown);
  const width = size?.w ?? 5;
  const height = size?.h ?? 2;
  const routines = offersRoutines(entity, phase);

  const call: Call = (service, optimistic) => void send({ entity: entity.id, service }, optimistic);
  const squares = <Controls entity={entity} phase={phase} call={call} narrow={width < 4} />;
  const list = <Routines entity={entity} iconOnly={width < 5} />;

  return (
    <div className={phase === 'needs' ? 'tile small-card is-alert' : 'tile small-card'}>
      <CardHead
        glyph={
          <span className={iconClass(phase)}>
            {phase === 'cleaning' ? (
              <Robot phase="cleaning" size={40} mini />
            ) : (
              <CardIcon owner={icon} name="bot" />
            )}
          </span>
        }
        name={entity.name}
        status={vacuumStatus(entity, shown, width >= 4)}
        warning={phase === 'needs'}
        onDetail={() => onView({ tab, detail: { kind: 'vacuum', id: entity.id } })}
      />
      {height >= 3 ? (
        // Tall enough for two rows: the standard buttons and the routines both, the picked first.
        controls || !routines ? (
          <>
            {squares}
            {routines && list}
          </>
        ) : (
          <>
            {list}
            {squares}
          </>
        )
      ) : controls ? (
        squares
      ) : (
        <Row entity={entity} phase={phase} call={call} iconOnly={width < 5} />
      )}
    </div>
  );
};
