import { useForm, useSelector } from '@tanstack/react-form';
import { type ApnsKey, ApnsKeySchema } from '@visor/shared/push';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Input, TextArea } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { draftForm, draftProblem, onDraftSubmit, resetDraft } from '@visor/ui/form';
import { toast } from '@visor/ui/toast';
import { type FC, useState } from 'react';
import { Form, Label, Text, TextField } from 'react-aria-components';

import { usePush, useRemoveApnsKey, useSaveApnsKey } from './push-hooks';
import { InlineBone } from './SettingsBones';

const EMPTY: ApnsKey = { key: '', keyId: '', teamId: '', topic: '' };

const PROBLEMS: Record<keyof ApnsKey, string> = {
  key: 'Paste the whole .p8 file, from BEGIN PRIVATE KEY to END PRIVATE KEY.',
  keyId: 'The Key ID is 10 letters and digits.',
  teamId: 'The Team ID is 10 letters and digits.',
  topic: "The bundle ID looks like com.example.visor, as the iPhone app's is.",
};

const trimmed = (draft: ApnsKey): ApnsKey => ({
  key: draft.key.trim(),
  keyId: draft.keyId.trim(),
  teamId: draft.teamId.trim(),
  topic: draft.topic.trim(),
});

// The first field the shared schema refuses, in the order they're asked for.
const keyProblem = (draft: ApnsKey) => {
  const value = trimmed(draft);

  const field = (['key', 'keyId', 'teamId', 'topic'] as const).find(
    (name) => !ApnsKeySchema.shape[name].safeParse(value[name]).success,
  );

  return field && PROBLEMS[field];
};

const useApnsKeyForm = () => {
  const save = useSaveApnsKey();

  const form = useForm({
    ...draftForm(EMPTY, keyProblem),
    // The key is never shown again, so a saved draft starts over empty; a refused one stays.
    onSubmit: async ({ value, formApi }) => {
      await save.mutateAsync(trimmed(value));
      resetDraft(formApi);
      toast.success('Push key saved');
    },
  });

  const problem = useSelector(form.store, (state) => draftProblem(state, keyProblem(state.values)));
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);
  const saving = useSelector(form.store, (state) => state.isSubmitting);

  return { form, problem, canSubmit, saving };
};

type KeyFieldProps = {
  name: Exclude<keyof ApnsKey, 'key'>;
  label: string;
  description: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
};

const KeyField: FC<KeyFieldProps> = ({ label, description, placeholder, disabled, ...field }) => (
  <TextField
    className="field field-mono"
    {...field}
    isDisabled={disabled}
    autoComplete="off"
    spellCheck="false"
    isRequired
    data-setting-field
  >
    <Label>{label}</Label>
    <Input placeholder={placeholder} />
    <Text slot="description">{description}</Text>
  </TextField>
);

const keyPlaceholder = (saved: boolean) =>
  saved ? 'Saved. Paste a new key to replace it.' : '-----BEGIN PRIVATE KEY-----';

// Removing asks first: Apple lets the .p8 file be downloaded only once.
const RemoveKey: FC<{ disabled: boolean }> = ({ disabled }) => {
  const remove = useRemoveApnsKey();
  const [asking, setAsking] = useState(false);

  return (
    <>
      <Button
        className="button button-quiet"
        isDisabled={disabled || remove.isPending}
        onPress={() => setAsking(true)}
      >
        Remove key
      </Button>
      <ConfirmDialog
        isOpen={asking}
        onOpenChange={setAsking}
        title="Remove the push key?"
        confirmLabel="Remove key"
        pendingLabel="Removing..."
        pending={remove.isPending}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              setAsking(false);
              toast.success('Push key removed');
            },
          })
        }
      >
        <p>
          The iPhone app stops getting notifications. Apple lets you download a key only once, so
          keep the .p8 file to save it again, or make a new key in your developer account.
        </p>
      </ConfirmDialog>
    </>
  );
};

type PemFieldProps = {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  saved: boolean;
};

const PemField: FC<PemFieldProps> = ({ value, onChange, disabled, saved }) => (
  <TextField
    className="field"
    value={value}
    onChange={onChange}
    isDisabled={disabled}
    autoComplete="off"
    spellCheck="false"
    isRequired
    data-setting-field
  >
    <Label>Push key</Label>
    <TextArea rows={5} placeholder={keyPlaceholder(saved)} />
    <Text slot="description">
      The .p8 file from Certificates, Identifiers &amp; Profiles, Keys, in your Apple developer
      account. Visor keeps it in its database and never shows it again.
    </Text>
  </TextField>
);

const ID_FIELDS = [
  {
    name: 'keyId',
    label: 'Key ID',
    description: 'Beside the key in your developer account.',
    placeholder: 'ABC123DEFG',
  },
  {
    name: 'teamId',
    label: 'Team ID',
    description: 'Under Membership details in your developer account.',
    placeholder: 'DEF456GHIJ',
  },
  {
    name: 'topic',
    label: 'Bundle ID',
    description: "The iPhone app's bundle ID, which notifications are addressed to.",
    placeholder: 'com.example.visor',
  },
] as const;

const saveLabel = (saving: boolean, saved: boolean) => {
  if (saving) return 'Saving...';

  return saved ? 'Replace key' : 'Save key';
};

/**
 * The APNs signing key that sends the iPhone app its notifications: the .p8 file from the Apple
 * developer account, its Key ID, the Team ID and the app's bundle ID. Visor keeps it as a secret
 * and only ever says whether one is saved.
 */
export const ApnsKeySettings: FC = () => {
  const push = usePush();
  const saved = push.data?.apns === true;
  const { form, problem, canSubmit, saving } = useApnsKeyForm();
  const disabled = saving || !push.data;

  return (
    <Form onSubmit={onDraftSubmit(form)}>
      <fieldset className="settings-section" data-setting-id="push.apns">
        <legend>iPhone notifications</legend>
        <p className="settings-section-description">
          The iPhone app's notifications go through Apple, signed with your push key.{' '}
          {push.data && (saved ? 'A key is saved.' : 'No key yet.')}
          {push.isPending && <InlineBone chars={12} />}
        </p>
        <form.Field name="key">
          {(field) => (
            <PemField
              value={field.state.value}
              onChange={field.handleChange}
              disabled={disabled}
              saved={saved}
            />
          )}
        </form.Field>
        <div className="settings-fields">
          {ID_FIELDS.map((props) => (
            <form.Field key={props.name} name={props.name}>
              {(field) => (
                <KeyField
                  {...props}
                  value={field.state.value}
                  onChange={field.handleChange}
                  disabled={disabled}
                />
              )}
            </form.Field>
          ))}
        </div>
        {problem && <ErrorNotice>{problem}</ErrorNotice>}
        <div className="settings-actions">
          {saved && <RemoveKey disabled={saving} />}
          <Button
            className="button button-primary"
            type="submit"
            isDisabled={disabled || !canSubmit}
          >
            {saveLabel(saving, saved)}
          </Button>
        </div>
      </fieldset>
    </Form>
  );
};
