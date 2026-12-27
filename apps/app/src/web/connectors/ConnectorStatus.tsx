import type { Connection } from '@visor/shared/integrations/connection';
import type { FC } from 'react';

import './assets/connectors.css';

type ConnectorStatusProps = { connection: Connection; short?: boolean };

export const ConnectorStatus: FC<ConnectorStatusProps> = ({ connection, short }) => (
  <span className="connector-status" data-state={connection.state}>
    <span className="connector-dot" aria-hidden="true" />
    <span>{short && connection.state === 'on' ? 'Connected' : connection.text}</span>
  </span>
);
