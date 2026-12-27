import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { CONNECTOR_FORMS } from './connector-forms';
import type { ConnectorField } from './connector-forms';
import { useSaveConnector } from './connector-hooks';
import type { Connector, ConnectorViews } from './connector-hooks';
import { ConnectorPlaces } from './ConnectorPlaces';

const shown = <View,>(field: ConnectorField<View>, view: View) => {
  if (field.kind === 'text') return field.saved(view) ?? 'Not set';

  if (!field.saved(view)) return 'Not set';

  return field.kept?.(view) ?? 'Saved';
};

const Fact: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div className="connector-fact">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

type DisconnectProps<K extends Connector> = {
  connector: K;
  saved: ConnectorViews[K];
  onDisconnected: () => void;
};

const Disconnect = <K extends Connector>({
  connector,
  saved,
  onDisconnected,
}: DisconnectProps<K>) => {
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

type ConnectorDetailsProps<K extends Connector> = {
  connector: K;
  saved: ConnectorViews[K];
  onChange: () => void;
  onDisconnected: () => void;
  children?: ReactNode;
};

export const ConnectorDetails = <K extends Connector>({
  connector,
  saved,
  onChange,
  onDisconnected,
  children,
}: ConnectorDetailsProps<K>) => {
  const { fields, url: urlOf } = CONNECTOR_FORMS[connector];
  const { name, about } = CONNECTOR_WORDS[connector];
  const url = urlOf?.(saved);

  return (
    <>
      <div className="form-modal-body">
        <div className="connector-body">
          <p>{about}</p>
          <dl>
            <ConnectorPlaces connector={connector} />
          </dl>
          <section className="connector-section" aria-label="Connection">
            <header>
              <h3>Connection</h3>
              <Button className="button button-quiet connector-change" onPress={onChange}>
                Change
              </Button>
            </header>
            <dl>
              {saved.facts.length > 0 && <Fact label="Now">{saved.facts.join(' · ')}</Fact>}
              {fields.map((field) => (
                <Fact key={field.key} label={field.words.title}>
                  {shown(field, saved)}
                </Fact>
              ))}
            </dl>
          </section>
          {children}
        </div>
      </div>
      <footer className="form-modal-footer">
        <Disconnect connector={connector} saved={saved} onDisconnected={onDisconnected} />
        {url && (
          <a className="button" href={url} target="_blank" rel="noopener noreferrer">
            Open {name}
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
      </footer>
    </>
  );
};
