import { useNavigate, useSearch } from '@tanstack/react-router';
import { BOT_CONNECTORS } from '@visor/shared/integrations/connector-words';
import type { FC } from 'react';

import { ConnectorDialog } from '~/web/connectors/ConnectorDialog';
import { ConnectorProblems } from '~/web/connectors/ConnectorProblems';
import { ConnectorRows } from '~/web/connectors/ConnectorRows';

import { BOT_CONNECTOR_IDS } from './connector-search';
import type { BotConnector } from './connector-search';

export const ConnectorsPanel: FC = () => {
  const navigate = useNavigate();
  const connector = useSearch({ strict: false, select: (search) => search.connector });

  const open = (next: BotConnector | undefined) =>
    void navigate({
      to: '/bot/connectors',
      search: (previous) => ({ ...previous, connector: next }),
      replace: !next,
    });

  return (
    <>
      <ConnectorProblems connectors={BOT_CONNECTOR_IDS} onOpen={open} />
      {BOT_CONNECTORS.map(({ title, connectors }) => (
        <ConnectorRows key={title} title={title} connectors={connectors} onOpen={open} />
      ))}
      {connector && (
        <ConnectorDialog key={connector} connector={connector} onClose={() => open(undefined)} />
      )}
    </>
  );
};
