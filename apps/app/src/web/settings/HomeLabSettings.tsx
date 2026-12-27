import { HOME_LAB_CONNECTORS } from '@visor/shared/integrations/connector-words';
import { useState } from 'react';
import type { FC } from 'react';

import { ConnectorDialog } from '~/web/connectors/ConnectorDialog';
import { ConnectorProblems } from '~/web/connectors/ConnectorProblems';
import { ConnectorRows } from '~/web/connectors/ConnectorRows';

export const HomeLabSettings: FC = () => {
  const [open, setOpen] = useState<(typeof HOME_LAB_CONNECTORS)[number]>();

  return (
    <>
      <ConnectorProblems connectors={HOME_LAB_CONNECTORS} onOpen={setOpen} />
      <ConnectorRows
        title="Home lab"
        titleHidden
        connectors={HOME_LAB_CONNECTORS}
        onOpen={setOpen}
      />
      {open && <ConnectorDialog key={open} connector={open} onClose={() => setOpen(undefined)} />}
    </>
  );
};
