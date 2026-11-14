import type { FrameCard } from '@visor/shared/frame';
import { busyRows, type CardSize } from '@visor/shared/frame-cards';
import type { FrameServer } from '@visor/shared/frame-servers';
import { formatPercent, formatUsage, statusText } from '@visor/shared/integrations/beszel-format';
import { useId } from 'react';

import type { CardLabel, CardOpens } from '../today/TodayTab';
import { OwnerIcon } from '../ui/OwnerIcon';
import { serverFoot } from './foot';
import { Meter } from './Meter';
import { type ServerLook, serverLook } from './server-look';
import { useServers } from './useServers';

import './servers.css';

const Missing = ({ text }: { text: string }) => (
  <div className="card card-missing">
    <span>{text}</span>
  </div>
);

// CPU, memory and disk, with their sizes where the card has room.
const ServerMeters = ({ system, look }: { system: FrameServer; look: ServerLook }) => (
  <span
    className="sv-meters"
    data-row={look.row || undefined}
    // A system that's down or paused shows its last readings faded.
    style={{
      gap: look.gap,
      marginTop: look.top,
      opacity: system.status === 'down' || system.status === 'paused' ? 0.55 : undefined,
    }}
  >
    <Meter
      label="CPU"
      look={look.row ? { value: look.value } : look}
      percent={system.cpu}
      detail={look.details && system.load ? `load ${system.load[0].toFixed(1)}` : undefined}
    />
    <Meter
      label="Memory"
      look={look.row ? { value: look.value } : look}
      {...(look.row ? { short: 'Mem' } : {})}
      percent={system.memoryPercent}
      detail={look.details && system.memory ? formatUsage(system.memory) : undefined}
    />
    <Meter
      label="Disk"
      look={look.row ? { value: look.value } : look}
      percent={system.diskPercent}
      detail={look.details && system.disk ? formatUsage(system.disk) : undefined}
    />
  </span>
);

// Up in the accent's teal, down in red, paused or waiting dim.
const DOTS = {
  up: 'var(--teal)',
  down: 'var(--danger)',
  paused: 'var(--dim)',
  pending: 'var(--dim)',
} as const;

const missingText = (servers: { systems: readonly unknown[] } | undefined) =>
  servers?.systems.length
    ? 'Beszel no longer reports this server.'
    : 'Connect Beszel in Visor, Bot, Connectors.';

/** One of Beszel's systems, big enough to read across the room; a tap opens its charts. */
export const ServerCard = ({
  card,
  size,
  opens,
}: {
  card: FrameCard;
  size: CardSize;
  opens: CardOpens;
}) => {
  const servers = useServers();
  const system = servers?.systems.find((item) => item.id === card.system);

  if (!system) return <Missing text={missingText(servers)} />;

  const look = serverLook(size);
  const name = card.title ?? system.name;

  return (
    <button
      type="button"
      className="card sv-card"
      style={{ padding: look.padding }}
      data-status={system.status}
      aria-label={`${name}, ${statusText(system)}`}
      onClick={() => opens.onView({ tab: opens.tab, today: { kind: 'server', id: system.id } })}
    >
      <span className="sv-head">
        {card.icon ? (
          <OwnerIcon name={card.icon} size={20} />
        ) : (
          <span className="sv-dot" style={{ background: DOTS[system.status] }} />
        )}
        <span className="sv-name" style={{ fontSize: look.name }}>
          {name}
        </span>
        {look.up && (
          <span
            className="sv-up"
            style={system.status === 'down' ? { color: DOTS.down } : undefined}
          >
            {statusText(system)}
          </span>
        )}
      </span>
      {look.os && system.os && <span className="sv-os">{system.os}</span>}
      <ServerMeters system={system} look={look} />
      {look.foot && <span className="sv-foot">{serverFoot(system, size.w >= 6 ? 3 : 2)}</span>}
    </button>
  );
};

/** The busiest containers across every system, with the system each runs on. */
export const BusyContainers = ({ size, ...label }: CardLabel & { size: CardSize }) => {
  const servers = useServers();
  const id = useId();
  const containers = (servers?.containers ?? []).slice(0, busyRows(size));

  return (
    <section className="card" aria-labelledby={id}>
      <h2 id={id} className="card-title">
        {label.icon && <OwnerIcon name={label.icon} size={18} />}
        {label.title ?? 'Busiest containers'}
      </h2>
      {containers.length ? (
        <div className="card-scroll">
          {containers.map((container) => (
            <div key={`${container.system}\n${container.name}`} className="row">
              <span className="row-title">{container.name}</span>
              <span className="row-ref">{container.system}</span>
              <span className="row-end">{formatPercent(container.cpu)}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="row-ref">
          {servers?.connected
            ? 'No containers running.'
            : 'Connect Beszel in Visor, Bot, Connectors.'}
        </p>
      )}
    </section>
  );
};
