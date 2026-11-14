import { FRAME_SCALES, type FrameEntity, type FrameHomeCall } from '@visor/shared/frame';
import { type CardSize, dialRange } from '@visor/shared/frame-cards';
import type { FrameIconName } from '@visor/shared/frame-icons';

import type { View } from '../active/view';
import { useLayout } from '../data/layout';
import { climateStatus, humanize } from '../home/climate';
import { CardHead } from '../home/SmallCards';
import { useClimateTarget } from '../home/useClimateTarget';
import { useHomeCall } from '../home/useHomeCall';
import { degrees } from '../today/weather';
import { Icon, type IconName } from '../ui/Icon';
import { CardIcon } from '../ui/OwnerIcon';
import { DIAL, dialPaths, type DialPlan, dialPlan } from './dial';

const MODE_ICONS: Record<string, IconName> = {
  off: 'power',
  heat: 'flame',
  cool: 'snowflake',
  heat_cool: 'thermometer',
  auto: 'thermometer',
  fan_only: 'fan',
  dry: 'droplet',
};

const MODE_TONES: Record<string, string> = { heat: 'heat', cool: 'cool' };

const actionText = (entity: FrameEntity) => {
  if (entity.state === 'off' || entity.hvacAction === 'off') return 'Off';

  if (entity.hvacAction === 'heating') return 'Heating';

  return entity.hvacAction === 'cooling' ? 'Cooling' : 'Idle';
};

type DialProps = { entity: FrameEntity; send: (call: FrameHomeCall) => Promise<boolean> };

type Steps = { off: boolean; nudge: (by: 1 | -1) => void };

const Step = ({ off, nudge, by }: Steps & { by: 1 | -1 }) => (
  <button
    type="button"
    className="round"
    aria-label={by < 0 ? 'Lower target' : 'Raise target'}
    disabled={off}
    onClick={() => nudge(by)}
  >
    <Icon name={by < 0 ? 'minus' : 'plus'} size={26} />
  </button>
);

/** The ring lit in the mode's color, with the knob at the target. */
const RingArt = ({ entity, target }: { entity: FrameEntity; target: number | undefined }) => {
  const range = dialRange(entity.unit);
  const dial = dialPaths(target ?? range.min, range, entity.state);

  return (
    <svg
      className={`dial-ring mode-${MODE_TONES[entity.state] ?? 'other'}`}
      viewBox={`0 0 ${DIAL.width} ${DIAL.height}`}
      aria-hidden="true"
    >
      <path className="dial-track" d={dial.track} />
      {dial.heat && <path className="dial-lit is-heat" d={dial.heat} />}
      {dial.cool && <path className="dial-lit is-cool" d={dial.cool} />}
      {entity.state !== 'off' && (
        <circle className="dial-knob" cx={dial.knob.x} cy={dial.knob.y} r="8" />
      )}
    </svg>
  );
};

/** Inside the ring: what it's doing, the target and the room. */
const Middle = ({ entity, target }: { entity: FrameEntity; target: number | undefined }) => {
  const shown = entity.state !== 'off' && target !== undefined;

  return (
    <div className="dial-middle">
      <span className="dial-action">{actionText(entity)}</span>
      <span className="dial-target" aria-live="polite">
        {shown ? target : 'Off'}
        {shown && <span className="dial-unit">{entity.unit ?? '°'}</span>}
      </span>
      {entity.current !== undefined && (
        <span className="dial-now">{degrees(entity.current)} now</span>
      )}
    </div>
  );
};

const StepRow = (steps: Steps) => (
  <div className="dial-steps">
    <Step {...steps} by={-1} />
    <Step {...steps} by={1} />
  </div>
);

/**
 * The dial at the plan's diameter, its steps in the open gap, beside it or under it, as the plan
 * places them.
 */
const Ring = ({ entity, send, plan }: DialProps & { plan: DialPlan }) => {
  const { target, nudge } = useClimateTarget(entity, send);
  const steps = { off: entity.state === 'off', nudge };

  return (
    <div className={`dial-area is-${plan.steps}`}>
      {plan.steps === 'sides' && <Step {...steps} by={-1} />}
      {/* The dial's font size is its diameter, so its parts size in `em`. */}
      <div className="dial" style={{ fontSize: `${Math.floor(plan.diameter)}px` }}>
        <RingArt entity={entity} target={target} />
        <Middle entity={entity} target={target} />
        {plan.steps === 'gap' && <StepRow {...steps} />}
      </div>
      {plan.steps === 'sides' && <Step {...steps} by={1} />}
      {plan.steps === 'below' && <StepRow {...steps} />}
    </div>
  );
};

/** The modes as icon buttons, the current one lit in its color. */
const Modes = ({ entity, send }: DialProps) =>
  entity.hvacModes && entity.hvacModes.length > 1 ? (
    <div className="dial-modes" role="group" aria-label="Mode">
      {entity.hvacModes.map((mode) => (
        <button
          key={mode}
          type="button"
          className={`dial-mode mode-${MODE_TONES[mode] ?? 'other'}${mode === entity.state ? ' is-on' : ''}`}
          aria-label={humanize(mode)}
          aria-pressed={mode === entity.state}
          onClick={() => void send({ entity: entity.id, service: 'set_hvac_mode', data: { mode } })}
        >
          <Icon name={MODE_ICONS[mode] ?? 'thermometer'} size={26} />
        </button>
      ))}
    </div>
  ) : null;

/**
 * A large thermostat, as the owner's Home Assistant card draws it: three quarters of a turn lit in
 * its mode's color, the target and the room inside, the steps under them, the modes as icon
 * buttons, and the fan, preset and humidity along the bottom.
 */
export const ClimateDial = ({
  entity,
  icon,
  size,
  tab,
  onView,
}: {
  entity: FrameEntity;
  /** The owner's icon for the card, beside its name. */
  icon?: FrameIconName;
  size: CardSize;
  tab: string;
  onView: (view: View) => void;
}) => {
  const scale = FRAME_SCALES[useLayout().scale];
  const { send } = useHomeCall(entity);
  const status = climateStatus(entity);

  const footer = [
    entity.fanMode && `Fan ${humanize(entity.fanMode).toLowerCase()}`,
    entity.preset && humanize(entity.preset),
    entity.humidity !== undefined && `${Math.round(entity.humidity)}% humidity`,
  ].filter(Boolean);

  const plan = dialPlan(size, scale, footer.length > 0);

  return (
    <section className={`tile climate-dial is-${status.tone}`} aria-label={entity.name}>
      <CardHead
        glyph={
          <span
            className={
              MODE_TONES[entity.state]
                ? `tile-icon is-tinted mode-${MODE_TONES[entity.state]}`
                : 'tile-icon'
            }
          >
            <CardIcon owner={icon} name={MODE_ICONS[entity.state] ?? 'thermometer'} />
          </span>
        }
        name={entity.name}
        onDetail={() => onView({ tab, detail: { kind: 'climate', id: entity.id } })}
      />
      <Ring entity={entity} send={send} plan={plan} />
      <Modes entity={entity} send={send} />
      {plan.footer && (
        <div className="dial-footer">
          {footer.map((item) => (
            <span key={String(item)}>{item}</span>
          ))}
        </div>
      )}
    </section>
  );
};
