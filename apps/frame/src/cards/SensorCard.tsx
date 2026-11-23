import type { FrameEntity } from '@visor/shared/frame';
import { type CardSize, sensorVariant } from '@visor/shared/frame-cards';
import { readingText } from '@visor/shared/frame-format';
import type { FrameIconName } from '@visor/shared/frame-icons';

import type { View } from '../active/view';
import { useFrame } from '../data/store';
import { stateText } from '../home/entity';
import { sensorLook } from '../home/sensor';
import { CardHead } from '../home/SmallCards';
import { CardIcon } from '../ui/OwnerIcon';
import { sparkPaths } from './graph';

const round = (value: number) => Math.round(value * 10) / 10;

// Where the header's text ends, in px from the card's left: padding, icon box and gap, then the
// longest line at about 0.55 of its font a character.
const textEnd = (lines: { text: string; font: number }[]) =>
  18 + 48 + 12 + Math.max(...lines.map(({ text, font }) => text.length * 0.55 * font)) + 12;

const SensorGraph = ({
  graph,
  end,
}: {
  graph: NonNullable<ReturnType<typeof sparkPaths>>;
  end: number;
}) => (
  <div
    className="sensor-graph"
    style={{ left: `max(38%, calc(${Math.ceil(end)}px * var(--scale)))` }}
  >
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <path className="sensor-area" d={graph.area} />
      <path className="sensor-line" d={graph.line} />
    </svg>
  </div>
);

/**
 * A sensor as Home Assistant's sensor card draws it: its icon box in the sensor's tint, the name
 * with the reading just under it as every card's status, the pair centred on the box; from five wide its last day over the
 * card's right part, from 38% across or past the text, whichever is further, out to the right and
 * bottom edges and clipped by the corner. From three rows high, today's range under the header.
 */
export const SensorCard = ({
  entity,
  icon: owner,
  size,
  tab,
  onView,
}: {
  entity: FrameEntity;
  icon?: FrameIconName;
  size: CardSize;
  tab: string;
  onView: (view: View) => void;
}) => {
  const history = useFrame('history')?.[entity.id];
  const unit = entity.unit ?? history?.unit;
  const { icon, tone } = sensorLook(unit);
  const numeric = Number.isFinite(Number(entity.state));
  const value = numeric ? readingText(entity.state, unit) : stateText(entity);

  const graph =
    numeric && sensorVariant(size) === 'graph' && history ? sparkPaths(history.points) : undefined;

  const mark = unit?.startsWith('°') ? '°' : (unit ?? '');

  const range =
    graph && size.h >= 3
      ? `${round(graph.low)}${mark} to ${round(graph.high)}${mark} today`
      : undefined;

  const end = textEnd([
    { text: entity.name, font: 18 },
    { text: value, font: 15 },
    ...(range ? [{ text: range, font: 13 }] : []),
  ]);

  return (
    <section
      className={`tile small-card sensor-card ${tone}${graph ? ' has-graph' : ''}`}
      aria-label={entity.name}
    >
      <CardHead
        glyph={
          <span className="tile-icon is-tinted">
            <CardIcon owner={owner} name={icon} />
          </span>
        }
        name={entity.name}
        status={value}
        onDetail={() => onView({ tab, detail: { kind: 'sensor', id: entity.id } })}
      />
      {range && <span className="sensor-range">{range}</span>}
      {graph && <SensorGraph graph={graph} end={end} />}
    </section>
  );
};
