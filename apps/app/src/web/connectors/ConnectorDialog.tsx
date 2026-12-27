import { useQuery } from '@tanstack/react-query';
import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { ConnectorId } from '@visor/shared/integrations/connector-words';
import { IconButton, Modal } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { X } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { connectorOptions, problemOf } from './connector-hooks';
import type { Connector, ConnectorViews } from './connector-hooks';
import { ConnectorDetails } from './ConnectorDetails';
import { ConnectorEditor } from './ConnectorEditor';
import { ConnectorMark } from './ConnectorMark';
import { ConnectorStatus } from './ConnectorStatus';
import { HomeAssistantVoice } from './HomeAssistantVoice';
import { HomepageKey } from './HomepageKey';

import '@visor/ui/dialogs/assets/form-modal.css';
import './assets/connectors.css';

type ConnectorDialogProps<K extends ConnectorId = ConnectorId> = {
  connector: K;
  onClose: () => void;
};

const needsLogin = ({ connection }: ConnectorViews[ConnectorId]) =>
  connection.state === 'off' || connection.state === 'error';

type ConnectorSettingsProps<K extends Connector> = ConnectorDialogProps<K> & {
  saved: ConnectorViews[K];
};

const ConnectorSettings = <K extends Connector>({
  connector,
  saved,
  onClose,
}: ConnectorSettingsProps<K>) => {
  const [editing, setEditing] = useState(() => needsLogin(saved));
  const problem = problemOf(saved);
  const voice = connector === 'home-assistant' && <HomeAssistantVoice />;

  return (
    <>
      {problem && (
        <div className="form-modal-error">
          <ErrorNotice>{problem}</ErrorNotice>
        </div>
      )}
      {editing ? (
        <ConnectorEditor
          connector={connector}
          saved={saved}
          onSaved={(view) => setEditing(needsLogin(view))}
          onCancel={() => (saved.connection.state === 'off' ? onClose() : setEditing(false))}
          onDisconnected={onClose}
        >
          {voice}
        </ConnectorEditor>
      ) : (
        <ConnectorDetails
          connector={connector}
          saved={saved}
          onChange={() => setEditing(true)}
          onDisconnected={onClose}
        >
          {voice}
        </ConnectorDetails>
      )}
    </>
  );
};

const ConnectorContent = <K extends Connector>({ connector, onClose }: ConnectorDialogProps<K>) => {
  const query = useQuery(connectorOptions(connector));

  if (query.data) {
    return <ConnectorSettings connector={connector} saved={query.data} onClose={onClose} />;
  }

  return (
    <div className="form-modal-body">
      <div className="connector-body">
        {query.error ? <QueryErrorNotice query={query} /> : <LoadingRing label="Loading" />}
      </div>
    </div>
  );
};

const ConnectorHeader: FC<{ connector: ConnectorId }> = ({ connector }) => {
  const { data } = useQuery(connectorOptions(connector));
  const { name } = CONNECTOR_WORDS[connector];
  const unset = data?.connection.state === 'off';

  return (
    <header className="form-modal-header connector-dialog-header">
      <ConnectorMark connector={connector} />
      <div>
        <Heading slot="title" level={2}>
          {unset ? `Connect ${name}` : name}
        </Heading>
        {data && !unset && <ConnectorStatus connection={data.connection} />}
      </div>
      <IconButton slot="close" label="Close">
        <X size={18} aria-hidden="true" />
      </IconButton>
    </header>
  );
};

export const ConnectorDialog: FC<ConnectorDialogProps> = ({ connector, onClose }) => (
  <ModalOverlay
    className="form-modal-overlay dialog-overlay"
    isOpen
    isDismissable
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <Modal className="form-modal dialog-modal connector-modal">
      <Dialog className="form-modal-dialog">
        <ConnectorHeader connector={connector} />
        {connector === 'homepage' ? (
          <HomepageKey />
        ) : (
          <ConnectorContent connector={connector} onClose={onClose} />
        )}
      </Dialog>
    </Modal>
  </ModalOverlay>
);
