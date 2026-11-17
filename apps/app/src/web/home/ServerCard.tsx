import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { serverParts } from '@visor/shared/frame-cards';
import type { ServerCard as System, ServersOverview } from '@visor/shared/integrations/beszel';
import { formatPercent, formatUsage, statusText } from '@visor/shared/integrations/beszel-format';
import { errorText } from '@visor/ui/api';
import type { FC } from 'react';

import { NetworkRate } from '@/web/servers/parts';
import { serversOptions } from '@/web/servers/queries';
import { ServerMeter } from '@/web/servers/ServerMeter';

import { ConnectBeszel } from './ConnectBeszel';
import { ServerBones } from './home-bones';
import type { HomeCardInfo } from './home-card-kinds';
import { type HomeCardSize, useHomeCardSize } from './home-card-size';
import { HomeCard, HomeEmpty } from './HomeCard';

import './assets/home-server.css';

/**
 * What a server card has room for, as the frame's: on Home's rows, 62 px apart against the frame's
 * 80, a card has the room of a frame card a row shorter. Two rows or fewer read as one line.
 */
const partsOf = ({ w, h }: HomeCardSize) => ({
  line: h <= 2,
  // Under four columns, each meter's name and reading go over its bar.
  narrow: w < 4,
  ...serverParts({ w, h: h - 1 }),
});

// Each meter's name, how full it is and, for memory and disk, what that comes to.
const readings = (system: System) =>
  [
    ['CPU', system.cpu, undefined],
    ['Memory', system.memoryPercent, system.memory],
    ['Disk', system.diskPercent, system.disk],
  ] as const;

const Foot: FC<{ system: System }> = ({ system }) => (
  <p className="home-server-foot">
    {system.network && <NetworkRate network={system.network} />}
    {system.temperature !== undefined && <span>{Math.round(system.temperature)} °C</span>}
    {system.containers !== undefined && (
      <span>
        {system.containers} {system.containers === 1 ? 'container' : 'containers'}
      </span>
    )}
  </p>
);

const Readings: FC<{ system: System; parts: ReturnType<typeof partsOf> }> = ({ system, parts }) => {
  if (parts.line)
    return (
      <p className="home-server-line">
        {readings(system).map(([label, percent]) => (
          <span key={label}>
            {label} {formatPercent(percent)}
          </span>
        ))}
      </p>
    );

  return (
    <>
      <div
        className="home-server-meters"
        data-row={parts.row || undefined}
        data-narrow={parts.narrow || undefined}
      >
        {readings(system).map(([label, percent, used]) => (
          <ServerMeter
            key={label}
            label={label}
            percent={percent}
            detail={parts.details && used ? formatUsage(used) : undefined}
          />
        ))}
      </div>
      {parts.foot && <Foot system={system} />}
      {parts.os && system.os && <p className="home-server-os">{system.os}</p>}
    </>
  );
};

type Overview = { data?: ServersOverview; error: Error | null };

/** The card's system, or what to say instead: Beszel unread or not set up, or the system gone. */
const systemOf = ({ data, error }: Overview, id: string | undefined) => {
  if (!data) return { title: "Visor can't read Beszel", detail: errorText(error) };

  if (!data.connected) return { title: 'No server', detail: <ConnectBeszel /> };

  const system = id ? data.systems.find((item) => item.id === id) : data.systems[0];

  if (system) return { system };

  if (data.error) return { title: "Visor can't read Beszel", detail: data.error };

  return id
    ? { title: 'Server not found', detail: 'Beszel no longer has this system.' }
    : { title: 'No systems yet', detail: 'Add an agent in Beszel and it shows here.' };
};

type ServerCardProps = {
  /** The Beszel system's id; unset, the first Beszel lists. */
  system?: string;
  /** Its name and icon, from Home's own chunk, so this one imports no icons. */
  info: HomeCardInfo;
};

/** The system's name and readings at its card's size, or why there's none to show. */
export const ServerCard: FC<ServerCardProps> = ({ system: id, info: { title, icon } }) => {
  const size = useHomeCardSize();
  const overview = useQuery(serversOptions('1h'));

  if (overview.isPending)
    return (
      <HomeCard title={title} icon={icon} busy>
        <ServerBones />
      </HomeCard>
    );

  const shown = systemOf(overview, id);

  if (!shown.system)
    return (
      <HomeCard title={title} icon={icon}>
        <HomeEmpty icon={icon} title={shown.title} detail={shown.detail} />
      </HomeCard>
    );

  const { system } = shown;

  return (
    <HomeCard
      title={system.name}
      icon={icon}
      reading
      link={
        <Link
          to="/servers/$id"
          params={{ id: system.id }}
          className="home-card-link home-server-status"
          data-status={system.status}
        >
          <span className="server-dot" aria-hidden="true" />
          {statusText(system)}
        </Link>
      }
    >
      <Readings system={system} parts={partsOf(size)} />
    </HomeCard>
  );
};
