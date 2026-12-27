import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { useState } from 'react';
import { Button } from 'react-aria-components';

import { CONNECTOR_FORMS } from './connector-forms';
import { useSaveConnector } from './connector-hooks';
import type { Connector, ConnectorViews } from './connector-hooks';

type ConnectorDisconnectProps<K extends Connector> = {
  connector: K;
  saved: ConnectorViews[K];
  onDisconnected: () => void;
};

export const ConnectorDisconnect = <K extends Connector>({
  connector,
  saved,
  onDisconnected,
}: ConnectorDisconnectProps<K>) => {
  const [open, setOpen] = useState(false);
  const save = useSaveConnector(connector);
  const { name } = CONNECTOR_WORDS[connector];

  return (
    <>
      <Button className="button button-quiet connector-remove" onPress={() => setOpen(true)}>
        Disconnect
      </Button>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title={`Disconnect ${name}?`}
        confirmLabel="Disconnect"
        pendingLabel="Disconnecting…"
        pending={save.isPending}
        error={save.error}
        onConfirm={() =>
          save.mutate(CONNECTOR_FORMS[connector].remove(saved), { onSuccess: onDisconnected })
        }
      >
        <p>Visor forgets the login you saved. Nothing changes in {name} itself.</p>
      </ConfirmDialog>
    </>
  );
};
