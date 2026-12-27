import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { FC } from 'react';

import { ConnectorSettingsLink } from '~/web/connectors/ConnectorSettingsLink';
import type { LinkedConnector } from '~/web/connectors/ConnectorSettingsLink';

export const ConnectSource: FC<{ source: LinkedConnector }> = ({ source }) => (
  <>
    Connect {CONNECTOR_WORDS[source].name} under <ConnectorSettingsLink connector={source} />.
  </>
);
