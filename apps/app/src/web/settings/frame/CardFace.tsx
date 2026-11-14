import type { FrameCard, FrameEntity, FrameEntityOption } from '@visor/shared/frame';
import { cardBox, hoursShown, nowLook, stepButtons } from '@visor/shared/frame-cards';
import { frameCondition, sunDown } from '@visor/shared/frame-conditions';
import { dueLabel } from '@visor/shared/frame-format';
import { entityDomain } from '@visor/shared/frame-layout';
import { bulbColor, dimmable, lightSteps } from '@visor/shared/frame-lights';
import { formatPercent, meterTone } from '@visor/shared/integrations/beszel-format';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Fan,
  Flame,
  House,
  LocateFixed,
  Minus,
  Pause,
  Play,
  Plus,
  Power,
  Snowflake,
  Square,
} from 'lucide-react';
import { type FC, type ReactNode, useId } from 'react';

import { useNow } from '@/web/shared/useNow';

import { CardIcon } from './CardIcon';
import { WeatherBackdrop, WeatherIcon } from './FrameIcon';
import { stateText } from './kinds';
import { type CardLook, cardLook, clockFace, listRows, rowTime } from './layout-editor';
import type { FrameLive } from './use-frame-stream';

/** What a card face draws from: the card, its name, and what the frame's stream says now. */
export type FaceProps = {
  card: FrameCard;
  name: string;
  option?: FrameEntityOption;
  live: FrameLive;
};

const degrees = (value: number | undefined, fallback: number) =>
  `${Math.round(value ?? fallback)}°`;

const entityOf = ({ card, live }: FaceProps): FrameEntity | undefined =>
  live.home?.entities.find((entity) => entity.id === card.entity);

const words = (text: string) => {
  const spaced = text.replaceAll('_', ' ');

  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

// Like "Idle, cool", as the frame's thermostat says it.
const climateStatus = (entity: FrameEntity | undefined) => {
  if (entity?.state === 'off') return 'Off';

  const action = entity?.hvacAction ? words(entity.hvacAction) : 'Idle';

  return `${action}, ${(entity?.state ?? 'cool').replaceAll('_', ' ')}`;
};

const MODES = [
  { mode: 'off', icon: Power },
  { mode: 'heat', icon: Flame },
  { mode: 'cool', icon: Snowflake },
  { mode: 'fan_only', icon: Fan },
] as const;

// Where the dial's minus and plus go, as the frame plans it: beside the dial when that leaves it
// larger, else in a row under it.
const stepsBeside = ({ w, h }: FrameCard) => {
  const width = w * 80 - 16 - 38;
  const height = h * 80 - 16 - 30 - 50 - 57 - 20;
  const beside = Math.min(width - 2 * (57 + 10), height);
  const below = Math.min(width, (height - 57 - 10) / 0.905);

  return beside >= below;
};

const Round: FC<{ by: -1 | 1 }> = ({ by }) => (
  <span className="fc-round">{by < 0 ? <Minus size={26} /> : <Plus size={26} />}</span>
);

// The three-quarter dial with minus and plus beside it or under it, and the modes along the bottom.
const Dial: FC<{ entity?: FrameEntity; card: FrameCard }> = ({ entity, card }) => {
  const beside = stepsBeside(card);

  return (
    <span className="fc-dial-wrap" data-mode={entity?.state === 'heat' ? 'heat' : 'cool'}>
      <span className="fc-dial-row">
        {beside && <Round by={-1} />}
        <svg className="fc-dial" viewBox="70 20 140 140" aria-hidden="true">
          <path d="M 99 149 A 58 58 0 1 1 181 149" className="fc-dial-track" />
          <path d="M 140 50 A 58 58 0 0 1 181 149" className="fc-dial-fill" />
          <circle cx="140" cy="50" r="6" className="fc-dial-knob" />
          <text x="140" y="92" className="fc-dial-action">
            {climateStatus(entity)}
          </text>
          <text x="140" y="127" className="fc-dial-target">
            {Math.round(entity?.target ?? 70)}
          </text>
          <text x="140" y="143" className="fc-dial-now">
            {degrees(entity?.current, 70)} now
          </text>
        </svg>
        {beside && <Round by={1} />}
      </span>
      {!beside && (
        <span className="fc-dial-steps">
          <Round by={-1} />
          <Round by={1} />
        </span>
      )}
      <span className="fc-modes">
        {MODES.filter(({ mode }) => !entity?.hvacModes || entity.hvacModes.includes(mode)).map(
          ({ mode, icon: Icon }) => (
            <span key={mode} data-on={(entity?.state ?? 'cool') === mode ? '' : undefined}>
              <Icon size={22} />
            </span>
          ),
        )}
      </span>
    </span>
  );
};

// A sample day for a sensor without history yet, so the card still shows its shape.
const SAMPLE_DAY = [44, 42, 41, 41, 43, 47, 52, 56, 58, 57, 54, 50, 47, 45].map(
  (value, index): [number, number] => [index, value],
);

// A smooth path through the points, each segment a curve whose handles follow its neighbours.
const smooth = (points: readonly [number, number][]) =>
  points
    .map(([x, y], index) => {
      if (index === 0) return `M ${x.toFixed(1)} ${y.toFixed(1)}`;

      const [x0, y0] = points[index - 1] ?? [x, y];
      const [xb, yb] = points[index - 2] ?? [x0, y0];
      const [xn, yn] = points[index + 1] ?? [x, y];
      const c1 = [x0 + (x - xb) / 6, y0 + (y - yb) / 6];
      const c2 = [x - (xn - x0) / 6, y - (yn - y0) / 6];

      return `C ${c1.map((n) => n.toFixed(1)).join(' ')} ${c2.map((n) => n.toFixed(1)).join(' ')} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

// The last day as a smooth line with a light fill under it, fading in over its left 15%.
const Graph: FC<{ points?: [number, number][] }> = ({ points }) => {
  const mask = useId();
  const series = points?.length ? points : SAMPLE_DAY;
  const values = series.map(([, value]) => value);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;

  const shape = values.map((value, index): [number, number] => [
    (index / Math.max(1, values.length - 1)) * 100,
    38 - ((value - low) / span) * 30,
  ]);

  const line = smooth(shape);

  return (
    <svg className="fc-graph" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${mask}-fade`}>
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.15" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id={mask}>
          <rect width="100" height="40" fill={`url(#${mask}-fade)`} />
        </mask>
      </defs>
      <g mask={`url(#${mask})`}>
        <path d={`${line} L 100 40 L 0 40 Z`} className="fc-graph-area" />
        <path d={line} className="fc-graph-line" />
      </g>
    </svg>
  );
};

type HeaderProps = { chip: ReactNode; name: string; status?: string; chevron?: boolean };

// Every card's header: the 48 px icon box, the title level with its top and the chevron on the
// title's line, and the status left under the title, both lines inside the box's height. Without
// a status, the title is centered on the box.
const Header: FC<HeaderProps> = ({ chip, name, status, chevron = false }) => (
  <span className="fc-light-head">
    {chip}
    <span className="fc-head-text" data-alone={status ? undefined : ''}>
      <span className="fc-head-title">
        <span className="fc-tile-name">{name}</span>
        {chevron && <ChevronRight className="fc-chevron" size={22} />}
      </span>
      {status && <span className="fc-head-status">{status}</span>}
    </span>
  </span>
);

const IconChip: FC<FaceProps> = (props) => (
  <span className="fc-chip">
    <CardIcon card={props.card} kind={props.option?.kind} size={24} />
  </span>
);

// A sensor: the header with its value as the status, and from 5 wide the last day's graph across
// the right of the card, out to its right and bottom edges.
const SensorCard: FC<FaceProps> = (props) => (
  <span className="fc fc-light fc-sensor" aria-hidden="true">
    <Header chip={<IconChip {...props} />} name={props.name} status={deviceState(props)} chevron />
    {props.card.w >= 5 && <Graph points={props.live.history?.[props.card.entity ?? '']?.points} />}
  </span>
);

type Row = { meta: string; text: string; warn?: boolean };

// One-line rows, as many as fit, from the list the card shows.
const listItems = ({ card, live }: FaceProps, now: number): Row[] => {
  const today = live.today;

  const lists: Record<string, Row[] | undefined> = {
    needs: today?.needs.map((need) => ({ meta: need.ref ?? words(need.kind), text: need.title })),
    events: today?.events.map((event) => ({
      meta: event.allDay ? 'All day' : rowTime(event.start),
      text: event.title,
    })),
    working: today?.working.map((work) => ({ meta: work.stage ?? 'Next', text: work.title })),
    todos: today?.todos.map((todo) => ({
      meta: dueLabel(todo.due, todo.overdue, now) ?? '',
      text: todo.title,
      warn: todo.overdue,
    })),
  };

  return lists[card.kind] ?? [];
};

const LINE_WIDTHS = [88, 72, 80, 64, 76, 58, 84, 68, 74, 62, 86, 70];

const Rows: FC<FaceProps> = (props) => {
  const items = listItems(props, useNow());
  const count = listRows(props.card.h);

  if (!items.length)
    return (
      <span className="fc-lines">
        {LINE_WIDTHS.slice(0, count).map((width) => (
          <span key={width} className="fc-line" style={{ width: `${width}%` }} />
        ))}
      </span>
    );

  return (
    <span className="fc-rows">
      {items.slice(0, count).map((item) => (
        <span key={`${item.meta} ${item.text}`} className="fc-row">
          <span className="fc-row-text">{item.text}</span>
          <span className="fc-row-meta" data-warn={item.warn ? '' : undefined}>
            {item.meta}
          </span>
        </span>
      ))}
    </span>
  );
};

const brightnessOf = (props: FaceProps) => entityOf(props)?.brightness ?? 27;

const lightOn = (props: FaceProps) =>
  (entityOf(props)?.state ?? props.option?.state ?? 'on') !== 'off';

const deviceState = (props: FaceProps) => {
  const domain = entityDomain(props.card.entity ?? '');
  const entity = entityOf(props);

  if (domain === 'light') return lightOn(props) ? 'On' : 'Off';

  if (domain === 'climate') return `${climateStatus(entity)} to ${degrees(entity?.target, 70)}`;

  return stateText(entity ?? props.option ?? {}) ?? 'Off';
};

// The quick steps as marks across a track, or up a tall bar.
const Marks: FC<{ steps: readonly number[]; axis: 'x' | 'y' }> = ({ steps, axis }) =>
  steps.map((step) => (
    <span
      key={step}
      className="fc-mark"
      data-axis={axis}
      style={axis === 'x' ? { left: `${step}%` } : { bottom: `${step}%` }}
    />
  ));

// The quick steps as buttons, from 4 wide and 3 high; the one the light is at shows as on.
const StepButtons: FC<{ steps: readonly number[]; level: number }> = ({ steps, level }) => (
  <span className="fc-step-buttons">
    {steps.map((step) => (
      <span key={step} data-on={Math.abs(step - level) <= 2 ? '' : undefined}>
        {step}
      </span>
    ))}
  </span>
);

// The light's icon in its chip, lit in the bulb's color while on.
const BulbChip: FC<FaceProps> = (props) => {
  const color = bulbColor(entityOf(props));

  return (
    <span
      className="fc-chip"
      style={lightOn(props) ? { color, background: `${color}24` } : undefined}
    >
      <CardIcon card={props.card} kind="light" size={24} />
    </span>
  );
};

// A dimmable light under 4 rows: its name and level, a thick track with the steps marked, and from
// 3 rows and 4 wide, the steps as buttons.
const LightSlider: FC<FaceProps> = (props) => {
  const steps = lightSteps(props.card);
  const level = lightOn(props) ? brightnessOf(props) : 0;

  return (
    <span className="fc fc-light" aria-hidden="true">
      <Header
        chip={<BulbChip {...props} />}
        name={props.name}
        status={lightOn(props) ? `${level}%` : 'Off'}
        chevron
      />
      <span className="fc-track">
        <span
          className="fc-track-fill"
          style={{ transform: `scaleX(${level / 100})`, background: bulbColor(entityOf(props)) }}
        />
        <Marks steps={steps} axis="x" />
      </span>
      {stepButtons(props.card) && <StepButtons steps={steps} level={level} />}
    </span>
  );
};

// From 4 rows: the header, a tall bar with the steps marked under it, and the steps as buttons.
const LightBar: FC<FaceProps> = (props) => {
  const steps = lightSteps(props.card);
  const level = lightOn(props) ? brightnessOf(props) : 0;

  return (
    <span className="fc fc-light" aria-hidden="true">
      <Header
        chip={<BulbChip {...props} />}
        name={props.name}
        status={lightOn(props) ? `${level}%` : 'Off'}
        chevron
      />
      <span className="fc-light-main">
        <span className="fc-bar">
          <span style={{ height: `${level}%`, background: bulbColor(entityOf(props)) }} />
          <Marks steps={steps} axis="y" />
        </span>
      </span>
      {stepButtons(props.card) && <StepButtons steps={steps} level={level} />}
    </span>
  );
};

// Whether a light dims, as the frame tells it; before the stream names it, as though it does.
const dims = (props: FaceProps) => {
  const entity = entityOf(props);

  return entity ? dimmable(entity) : true;
};

// A vacuum's row: its start, stop, dock and locate buttons, or its first two routines.
const VacuumControl: FC<FaceProps> = (props) => {
  if (props.card.controls)
    return (
      <span className="fc-controls">
        {(
          [
            ['start', Play],
            ['stop', Square],
            ['dock', House],
            ['locate', LocateFixed],
          ] as const
        ).map(([key, Glyph]) => (
          <span key={key}>
            <Glyph size={24} />
          </span>
        ))}
      </span>
    );

  const routines = entityOf(props)?.routines?.slice(0, 2) ?? [];

  return routines.length ? (
    <span className="fc-routines">
      {routines.map((routine) => (
        <span key={routine.id} className="fc-action">
          {routine.name}
        </span>
      ))}
    </span>
  ) : (
    <span className="fc-action">Start</span>
  );
};

// A small device's control under its header, as the frame draws it by kind.
const Control: FC<FaceProps & { domain: string }> = (props) => {
  const state = (entityOf(props)?.state ?? props.option?.state ?? '').toLowerCase();

  if (props.domain === 'vacuum') return <VacuumControl {...props} />;

  if (props.domain === 'cover')
    return (
      <span className="fc-controls">
        <span>
          <ArrowUp size={24} />
        </span>
        {entityOf(props)?.canStop && (
          <span>
            <Square size={24} />
          </span>
        )}
        <span>
          <ArrowDown size={24} />
        </span>
      </span>
    );

  if (props.domain === 'lock')
    return <span className="fc-action">{state === 'locked' ? 'Unlock' : 'Lock'}</span>;

  if (props.domain === 'media_player')
    return (
      <span className="fc-action">
        {state === 'playing' ? <Pause size={22} /> : <Play size={22} />}
      </span>
    );

  if (props.domain === 'scene' || props.domain === 'script')
    return <span className="fc-action">Run</span>;

  if (['switch', 'fan', 'light', 'input_boolean'].includes(props.domain))
    return (
      <span className="fc-toggle" data-on={state === 'on' ? '' : undefined}>
        <span />
      </span>
    );

  return null;
};

// A small device: the light card's header row (its icon in a box, its name, its state at the right
// and a chevron to its screen), then its main control.
const Tile: FC<FaceProps> = (props) => {
  const domain = entityDomain(props.card.entity ?? '');

  return (
    <span className="fc fc-light fc-tile" data-domain={domain} aria-hidden="true">
      <Header
        chip={<IconChip {...props} />}
        name={props.name}
        status={deviceState(props)}
        chevron
      />
      <Control {...props} domain={domain} />
    </span>
  );
};

// How wide the backdrop's shapes may be, kept clear of the temperature and condition.
const artWidth = (card: FrameCard, look: ReturnType<typeof nowLook>, label: string) => {
  const text = look.pad + Math.max(1.65 * look.temperature, 11 * label.length) + 16;

  return Math.max(
    0,
    Math.min(look.sky * (296 / 200), (cardBox(card).width - text) / (1 - 86 / 296)),
  );
};

// The weather now on its sky: the temperature and condition on the backdrop's band, the shapes at
// its right, and the feels-like line under it, as the frame draws it.
const WeatherNow: FC<FaceProps & { details?: boolean }> = ({ card, live, details = false }) => {
  const forecast = live.weather;
  const now = forecast?.now;
  const today = forecast?.daily[0];
  const condition = now?.condition ?? 'sunny';
  const { label } = frameCondition(condition);
  const look = nowLook(card);
  const night = sunDown(forecast?.sunrise, forecast?.sunset, useNow());

  return (
    <>
      <span
        className="fc-sky-band"
        style={{ padding: look.pad, ...(details ? { height: look.sky } : {}) }}
      >
        <WeatherBackdrop condition={condition} night={night} width={artWidth(card, look, label)} />
        <span className="fc-weather-temp" style={{ fontSize: look.temperature }}>
          {degrees(now?.temperature, 74)}
        </span>
        <span className="fc-weather-text">{label}</span>
      </span>
      <span className="fc-weather-more" style={{ padding: look.pad }}>
        Feels like {degrees(now?.apparent ?? now?.temperature, 72)}. High{' '}
        {degrees(now?.high ?? today?.high, 78)}, low {degrees(now?.low ?? today?.low, 61)}.
      </span>
    </>
  );
};

const Hourly: FC<FaceProps> = ({ card, live }) => {
  const hours = live.weather?.hourly ?? [];
  const count = hoursShown(card);

  return (
    <span className="fc-hours">
      {hours.slice(0, count).map((hour) => (
        <span key={hour.at}>
          <span className="fc-muted">{rowTime(hour.at).replace(':00', '')}</span>
          <WeatherIcon condition={hour.condition} size={30} />
          {degrees(hour.temperature, 0)}
        </span>
      ))}
    </span>
  );
};

const Daily: FC<FaceProps> = ({ card, live }) => (
  <span className="fc-rows">
    {(live.weather?.daily ?? []).slice(0, Math.min(7, listRows(card.h))).map((day) => (
      <span key={day.date} className="fc-row">
        <WeatherIcon condition={day.condition} size={24} />
        <span className="fc-row-text">{day.date.slice(5)}</span>
        <span className="fc-row-meta">{`${degrees(day.high, 0)} / ${degrees(day.low, 0)}`}</span>
      </span>
    ))}
  </span>
);

const Clock: FC = () => {
  const now = useNow();

  return <span className="fc-clock">{clockFace(now)}</span>;
};

const Camera: FC = () => (
  <span className="fc-video">
    <span className="fc-live">
      <span />
      Live
    </span>
    <Play size={44} />
  </span>
);

const systemOf = ({ card, live }: FaceProps) =>
  live.servers?.systems.find((system) => system.id === card.system);

// A server card's meters, from the frame's own reading of Beszel, or a sample before one comes.
const ServerMeters: FC<FaceProps> = (props) => {
  const system = systemOf(props);

  const meters = [
    { label: 'CPU', percent: system?.cpu ?? 34 },
    { label: 'Memory', percent: system?.memoryPercent ?? 72 },
    { label: 'Disk', percent: system?.diskPercent ?? 81 },
  ];

  return (
    <span className="fc-meters">
      {meters.map(({ label, percent }) => (
        <span key={label} className="fc-meter" data-tone={meterTone(percent)}>
          <span>{label}</span>
          <span className="fc-meter-track">
            <span style={{ width: `${Math.min(100, percent)}%` }} />
          </span>
          <span>{formatPercent(percent)}</span>
        </span>
      ))}
    </span>
  );
};

// The busiest containers across the systems, as many as fit.
const Busiest: FC<FaceProps> = ({ card, live }) => (
  <span className="fc-rows">
    {(live.servers?.containers ?? []).slice(0, listRows(card.h)).map((container) => (
      <span key={`${container.system}\n${container.name}`} className="fc-row">
        <span className="fc-row-text">{container.name}</span>
        <span className="fc-row-meta">{formatPercent(container.cpu)}</span>
      </span>
    ))}
  </span>
);

const BODIES: Partial<Record<CardLook, FC<FaceProps>>> = {
  'server-meters': (props) => <ServerMeters {...props} />,
  'server-details': (props) => <ServerMeters {...props} />,
  'climate-row': (props) => (
    <span className="fc-stepper">
      <span className="fc-round">
        <Minus size={26} />
      </span>
      <span className="fc-bigger">{degrees(entityOf(props)?.target, 70)}</span>
      <span className="fc-round">
        <Plus size={26} />
      </span>
    </span>
  ),
  'climate-dial': (props) => <Dial entity={entityOf(props)} card={props.card} />,
  list: (props) =>
    props.card.kind === 'containers' ? <Busiest {...props} /> : <Rows {...props} />,
  'camera-event': () => <span className="fc-muted">Motion, 2 min ago</span>,
  'camera-video': () => <Camera />,
  clock: () => <Clock />,
  hourly: (props) => <Hourly {...props} />,
  daily: (props) => <Daily {...props} />,
};

// Looks drawn as a small tile rather than a titled card.
const TILES = new Set<CardLook>(['climate-number', 'device']);

// Looks drawn under the small cards' header row: icon box and title.
const HEADED = new Set<CardLook>(['climate-dial', 'camera-event', 'camera-video']);

/**
 * A card's face as the frame draws it at its size, at the frame's own scale: a small device as a
 * tile, else its title over a thermostat's dial, a graph, a light's bar, a list's rows, the weather
 * on its backdrop or a camera's picture, from the owner's live data where there is some.
 */
export const CardFace: FC<FaceProps> = (props) => {
  const look = cardLook(props.card);

  if (look === 'light-bar') return <LightBar {...props} />;

  if (look === 'sensor-value' || look === 'sensor-graph') return <SensorCard {...props} />;

  if (look === 'light-slider')
    return dims(props) ? <LightSlider {...props} /> : <Tile {...props} />;

  if (TILES.has(look)) return <Tile {...props} />;

  if (look.startsWith('weather-') && look !== 'weather-temp')
    return (
      <span className="fc fc-sky" data-look={look} aria-hidden="true">
        <WeatherNow {...props} details={look === 'weather-details'} />
      </span>
    );

  const Body = BODIES[look];
  const condition = props.live.weather?.now?.condition;

  // The camera and the thermostat dial share the small cards' header row.
  if (HEADED.has(look))
    return (
      <span className="fc fc-light" data-look={look} aria-hidden="true">
        <Header chip={<IconChip {...props} />} name={props.name} />
        <span className="fc-body">{Body && <Body {...props} />}</span>
      </span>
    );

  return (
    <span className="fc" data-look={look} aria-hidden="true">
      <span className="fc-title">
        <CardIcon
          card={props.card}
          kind={props.option?.kind}
          size={20}
          {...(condition ? { condition } : {})}
        />
        {props.name}
      </span>
      <span className="fc-body">
        {Body && <Body {...props} />}
        {look === 'weather-temp' && (
          <span className="fc-big">{degrees(props.live.weather?.now?.temperature, 74)}</span>
        )}
      </span>
    </span>
  );
};
