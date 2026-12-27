import { useForm, useSelector } from '@tanstack/react-form';
import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import type { ReactNode } from 'react';
import { Button, Form } from 'react-aria-components';

import { CONNECTOR_FORMS, draftOf, isKept, missingFrom, valueIn } from './connector-forms';
import type { ConnectorDraft, ConnectorField } from './connector-forms';
import { useSaveConnector } from './connector-hooks';
import type { Connector, ConnectorViews } from './connector-hooks';
import { ConnectorDisconnect } from './ConnectorDisconnect';
import { ConnectorFieldInput } from './ConnectorFields';

type ConnectorEditorProps<K extends Connector> = {
  connector: K;
  saved: ConnectorViews[K];
  onSaved: (view: ConnectorViews[K]) => void;
  onCancel: () => void;
  onDisconnected: () => void;
  children?: ReactNode;
};

const useConnectorForm = <K extends Connector>({
  connector,
  saved,
  onSaved,
}: Pick<ConnectorEditorProps<K>, 'connector' | 'saved' | 'onSaved'>) => {
  const { update } = CONNECTOR_FORMS[connector];
  const fields: readonly ConnectorField<ConnectorViews[K]>[] = CONNECTOR_FORMS[connector].fields;
  const save = useSaveConnector(connector);

  const form = useForm({
    ...draftForm<ConnectorDraft>(
      draftOf(fields, saved),
      (draft) => missingFrom(fields, saved, draft)?.words.title,
    ),
    onSubmit: async ({ value, formApi }) => {
      const view = await save.mutateAsync(update(valueIn(fields, value)));

      resetDraft(formApi, draftOf(fields, view));
      onSaved(view);
    },
  });

  const draft = useSelector(form.store, (state) => state.values);
  const failing = saved.connection.state === 'error';

  const canSave = useSelector(
    form.store,
    (state) => state.canSubmit && (failing || !state.isDefaultValue),
  );

  return { form, draft, fields, canSave, saving: save.isPending, error: save.error };
};

export const ConnectorEditor = <K extends Connector>({
  connector,
  saved,
  onSaved,
  onCancel,
  onDisconnected,
  children,
}: ConnectorEditorProps<K>) => {
  const { form, draft, fields, canSave, saving, error } = useConnectorForm({
    connector,
    saved,
    onSaved,
  });

  const unset = saved.connection.state === 'off';
  const first = missingFrom(fields, saved, draftOf(fields, saved)) ?? fields[0];

  return (
    <Form onSubmit={onDraftSubmit(form)}>
      <div className="form-modal-body">
        <div className="connector-body">
          <p>{CONNECTOR_WORDS[connector].about}</p>
          {fields.map((field) => (
            <ConnectorFieldInput
              key={field.key}
              field={field}
              stored={isKept(field, fields, saved, draft)}
              value={draft[field.key] ?? ''}
              onChange={(value) => form.setFieldValue(field.key, value)}
              disabled={saving}
              autoFocus={field.key === first?.key}
            />
          ))}
          {error && <ErrorNotice>{errorText(error)}</ErrorNotice>}
          {children}
        </div>
      </div>
      <footer className="form-modal-footer">
        {saved.connection.state === 'error' && (
          <ConnectorDisconnect
            connector={connector}
            saved={saved}
            onDisconnected={onDisconnected}
          />
        )}
        <Button className="button button-quiet" onPress={onCancel} isDisabled={saving}>
          Cancel
        </Button>
        <Button className="button button-primary" type="submit" isDisabled={!canSave || saving}>
          {saving ? 'Connecting…' : unset ? 'Connect' : 'Save and reconnect'}
        </Button>
      </footer>
    </Form>
  );
};
