import { useQuery } from '@tanstack/react-query';
import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { ConnectorId } from '@visor/shared/integrations/connector-words';
import { errorText } from '@visor/ui/api';
import { Bone, wave } from '@visor/ui/feedback/Skeleton';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { connectorOptions } from './connector-hooks';
import type { ConnectorViews } from './connector-hooks';
import { ConnectorMark } from './ConnectorMark';
import { ConnectorStatus } from './ConnectorStatus';
import { usedIn } from './used-in';

import './assets/connectors.css';

const lineOf = (connector: ConnectorId, view: ConnectorViews[ConnectorId]) => {
  const { account } = view.connection;
  const facts = 'facts' in view ? view.facts : [];
  const line = [...(account ? [account] : []), ...facts].join(' · ');

  return view.connection.state === 'on' && line ? line : CONNECTOR_WORDS[connector].pitch;
};

type ConnectorRowProps = { connector: ConnectorId; index: number; onOpen: () => void };

const RowEnd: FC<{ view: ConnectorViews[ConnectorId] }> = ({ view: { connection } }) =>
  connection.state === 'off' ? (
    <span className="button connector-set-up">Set up</span>
  ) : (
    <>
      <ConnectorStatus connection={connection} short />
      <ChevronRight size={18} aria-hidden="true" className="connector-chevron" />
    </>
  );

const ConnectorRow: FC<ConnectorRowProps> = ({ connector, index, onOpen }) => {
  const { data, error } = useQuery(connectorOptions(connector));
  const { name } = CONNECTOR_WORDS[connector];
  const places = usedIn(connector);

  return (
    <li data-setting-id={`connector.${connector}`}>
      <Button className="connector-row" onPress={onOpen}>
        <ConnectorMark connector={connector} />
        <span className="connector-about" style={wave(index)}>
          <strong>{name}</strong>
          <span>
            {data ? lineOf(connector, data) : error ? errorText(error) : <Bone width="62%" />}
          </span>
        </span>
        {data && data.connection.state !== 'off' && places && (
          <span className="connector-used">Used in {places}</span>
        )}
        {data && <RowEnd view={data} />}
      </Button>
    </li>
  );
};

type ConnectorRowsProps<K extends ConnectorId> = {
  connectors: readonly K[];
  title: string;
  titleHidden?: boolean;
  onOpen: (connector: K) => void;
};

export const ConnectorRows = <K extends ConnectorId>({
  connectors,
  title,
  titleHidden,
  onOpen,
}: ConnectorRowsProps<K>) => (
  <section className="connector-card" aria-label={title} data-vim-pane>
    {!titleHidden && <h2>{title}</h2>}
    <ul className="connector-rows" data-vim-list="controls">
      {connectors.map((connector, index) => (
        <ConnectorRow
          key={connector}
          connector={connector}
          index={index}
          onOpen={() => onOpen(connector)}
        />
      ))}
    </ul>
  </section>
);
