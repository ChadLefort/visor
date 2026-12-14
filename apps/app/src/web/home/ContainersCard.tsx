import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { formatBytes } from '@visor/shared/bytes';
import { formatPercent } from '@visor/shared/integrations/beszel-format';
import { errorText } from '@visor/ui/api';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { FC, ReactNode } from 'react';

import { ConnectBeszel } from './ConnectBeszel';
import { ServerBones } from './home-bones';
import type { HomeCardInfo } from './home-card-kinds';
import { rowsThatFit, useHomeCardSize } from './home-card-size';
import { homeServersOptions } from './home-servers';
import { HomeCard, HomeEmpty } from './HomeCard';

import './assets/home-server.css';

/**
 * The busiest containers across every system, busiest first: as many whole rows as fit, each its
 * name and CPU, with its system and memory once the card is five columns wide. Rows are Home's own
 * one-line rows, not the frame's 52 px ones, so `busyRows` isn't what counts them.
 */
export const ContainersCard: FC<{ info: HomeCardInfo }> = ({ info: { title, icon } }) => {
  const size = useHomeCardSize();
  const overview = useQuery(homeServersOptions);
  const data = overview.data;
  const containers = data?.containers ?? [];
  const wide = size.w >= 5;

  const empty = (what: string, detail: ReactNode) => (
    <HomeEmpty icon={icon} title={what} detail={detail} />
  );

  return (
    <HomeCard
      title={title}
      icon={icon}
      busy={overview.isPending}
      link={
        data?.connected && (
          <Link to="/servers" className="home-card-link" {...{ [VIM.stop]: true }}>
            Servers
          </Link>
        )
      }
    >
      {overview.isPending ? (
        <ServerBones />
      ) : !data ? (
        empty("Visor can't read Beszel", errorText(overview.error))
      ) : !data.connected ? (
        empty('No containers', <ConnectBeszel />)
      ) : containers.length ? (
        <ul className="home-rows home-containers">
          {containers.slice(0, rowsThatFit(size, 'line')).map((container) => {
            const content = (
              <>
                <span className="home-row-text">{container.name}</span>
                {wide && <span className="home-row-meta">{container.system}</span>}
                {wide && (
                  <span className="home-container-memory">{formatBytes(container.memory)}</span>
                )}
                <span className="home-container-cpu">{formatPercent(container.cpu)}</span>
              </>
            );

            return (
              <li
                key={`${container.systemId ?? container.system}/${container.id ?? container.name}`}
                className={container.systemId ? undefined : 'home-row home-row-still'}
              >
                {container.systemId ? (
                  <Link to="/servers/$id" params={{ id: container.systemId }} className="home-row">
                    {content}
                  </Link>
                ) : (
                  content
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        empty('No containers', data.error ?? 'Beszel reports no running containers.')
      )}
    </HomeCard>
  );
};
