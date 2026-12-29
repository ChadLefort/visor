import { useForm, useSelector } from '@tanstack/react-form';
import type { JiraConnection } from '@visor/shared/jira/jira-boards';
import { JIRA_LOGIN_COPY, keepsJiraToken } from '@visor/shared/jira/jira-login';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { ButtonBone } from '@visor/ui/feedback/Skeleton';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { PasswordInput } from '@visor/ui/forms/PasswordField';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Form, Label, Text, TextField } from 'react-aria-components';

import { useSaveJiraLogin } from './board-queries';
import './assets/login.css';

type LoginDraft = { url: string; email: string; token: string };

type LoginProps = { connection: JiraConnection };

const draftOf = ({ login }: JiraConnection): LoginDraft => ({
  url: login ? new URL(login.url).host : '',
  email: login?.email ?? '',
  token: '',
});

const missingFrom = (connection: JiraConnection, draft: LoginDraft) => {
  if (!draft.url.trim()) return JIRA_LOGIN_COPY.address;

  if (!draft.email.trim()) return JIRA_LOGIN_COPY.email;

  return draft.token.trim() || keepsJiraToken(connection.login, draft)
    ? undefined
    : JIRA_LOGIN_COPY.token;
};

const useLoginForm = (connection: JiraConnection, onSaved: () => void) => {
  const save = useSaveJiraLogin();

  const form = useForm({
    ...draftForm(draftOf(connection), (draft) => missingFrom(connection, draft)),
    onSubmit: async ({ value: { url, email, token }, formApi }) => {
      const saved = await save.mutateAsync({ url, email, ...(token.trim() ? { token } : {}) });

      resetDraft(formApi, draftOf(saved));
      save.reset();
      onSaved();
    },
  });

  const draft = useSelector(form.store, (state) => state.values);

  const canSave = useSelector(
    form.store,
    (state) => state.canSubmit && (!connection.connected || !state.isDefaultValue),
  );

  return { form, draft, canSave: canSave && !save.isPending, save };
};

type LoginFormProps = LoginProps & { onClose: () => void };

const LoginForm: FC<LoginFormProps> = ({ connection, onClose }) => {
  const { form, draft, canSave, save } = useLoginForm(connection, onClose);
  const { isPending: saving, error } = save;
  const problem = error ? errorText(error) : connection.login?.tokenSet && connection.error;

  return (
    <Form className="jira-login" onSubmit={onDraftSubmit(form)}>
      <TextField
        className="field field-mono"
        value={draft.url}
        onChange={(url) => form.setFieldValue('url', url)}
        isDisabled={saving}
        autoComplete="off"
      >
        <Label>{JIRA_LOGIN_COPY.address}</Label>
        <Input
          placeholder={JIRA_LOGIN_COPY.addressExample}
          inputMode="url"
          autoCapitalize="none"
          noPasswordManager
        />
      </TextField>
      <TextField
        className="field"
        type="email"
        value={draft.email}
        onChange={(email) => form.setFieldValue('email', email)}
        isDisabled={saving}
        autoComplete="off"
      >
        <Label>{JIRA_LOGIN_COPY.email}</Label>
        <Input placeholder={JIRA_LOGIN_COPY.emailExample} noPasswordManager />
      </TextField>
      <TextField
        className="field field-mono"
        type="password"
        value={draft.token}
        onChange={(token) => form.setFieldValue('token', token)}
        isDisabled={saving}
        autoComplete="off"
      >
        <Label>{JIRA_LOGIN_COPY.token}</Label>
        <PasswordInput
          noPasswordManager
          placeholder={
            keepsJiraToken(connection.login, draft) ? JIRA_LOGIN_COPY.tokenSaved : undefined
          }
        />
        <Text slot="description">
          {JIRA_LOGIN_COPY.tokenAbout}{' '}
          <a
            className="text-button"
            href={JIRA_LOGIN_COPY.tokenUrl}
            target="_blank"
            rel="noreferrer"
          >
            {JIRA_LOGIN_COPY.tokenLink}
          </a>
        </Text>
      </TextField>
      {problem && <ErrorNotice>{problem}</ErrorNotice>}
      <div className="jira-login-actions">
        <Button className="button button-primary" type="submit" isDisabled={!canSave}>
          {saving
            ? JIRA_LOGIN_COPY.checking
            : connection.connected
              ? JIRA_LOGIN_COPY.save
              : JIRA_LOGIN_COPY.connect}
        </Button>
        {connection.connected && (
          <Button className="button button-quiet" onPress={onClose} isDisabled={saving}>
            Cancel
          </Button>
        )}
        {!connection.connected && connection.login?.tokenSet && <Disconnect />}
      </div>
    </Form>
  );
};

const Disconnect: FC = () => {
  const [open, setOpen] = useState(false);
  const save = useSaveJiraLogin();

  return (
    <>
      <Button className="button button-quiet" onPress={() => setOpen(true)}>
        {JIRA_LOGIN_COPY.disconnect}
      </Button>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title={JIRA_LOGIN_COPY.disconnectAsk}
        confirmLabel={JIRA_LOGIN_COPY.disconnect}
        pendingLabel="Disconnecting..."
        action={save}
        onConfirm={() => save.mutate({ remove: true }, { onSuccess: () => setOpen(false) })}
      >
        <p>{JIRA_LOGIN_COPY.disconnectAbout}</p>
      </ConfirmDialog>
    </>
  );
};

export const JiraLoginBones: FC = () => (
  <div className="jira-login-actions">
    <ButtonBone label="Change" />
    <ButtonBone label={JIRA_LOGIN_COPY.disconnect} className="button button-quiet" />
  </div>
);

export const JiraLogin: FC<LoginProps> = ({ connection }) => {
  const [changing, setChanging] = useState(false);

  if (!connection.connected || changing) {
    const { url, email, tokenSet } = connection.login ?? {};

    return (
      <LoginForm
        key={`${url} ${email} ${tokenSet}`}
        connection={connection}
        onClose={() => setChanging(false)}
      />
    );
  }

  return (
    <div className="jira-login-actions">
      <Button className="button" onPress={() => setChanging(true)}>
        Change
      </Button>
      <Disconnect />
    </div>
  );
};
