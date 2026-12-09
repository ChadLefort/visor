import { useForm } from '@tanstack/react-form';
import { EXTENSION_SETTINGS } from '@visor/shared/browser/browser-extension';
import { Input } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, FieldError, Form, Label, Text, TextField } from 'react-aria-components';

import { usePairingDraft, usePairingSteps } from './onboarding';
import type { DraftStatus } from './onboarding';
import { errorMessage } from './state';

type ConnectionCodeFormProps = {
  value: string;
  onChange: (code: string) => void;
  onBlur: () => void;
  status: DraftStatus;
};

const ConnectionCodeForm: FC<ConnectionCodeFormProps> = ({ value, onChange, onBlur, status }) => {
  const { origin, step, error, save, allow, connect } = usePairingSteps(value, status);
  const host = origin ? new URL(origin).hostname : '';

  const submit = () => {
    if (step === 'access') allow();
    else if (step === 'connect') connect();
  };

  return (
    <Form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <TextField
        className="field"
        name="code"
        type="password"
        isRequired
        isDisabled={step === 'connecting'}
        isInvalid={Boolean(value.trim()) && !origin}
        value={value}
        onChange={(next) => {
          onChange(next);
          save(next);
        }}
        onBlur={onBlur}
      >
        <Label>Connection code</Label>
        <Input autoComplete="off" spellCheck={false} />
        {origin && (
          <Text slot="description">
            Backend: <span className="origin">{origin}</span>
          </Text>
        )}
        <FieldError>Paste a valid connection code from Visor.</FieldError>
      </TextField>
      {step === 'access' && (
        <p className="secondary">
          Chrome asks you to allow access to <span className="origin">{host}</span>. If it closes
          this popup, Visor still finishes connecting once you allow it.
        </p>
      )}
      <Button
        className="button button-primary"
        type="button"
        onPress={submit}
        isDisabled={step === 'code' || step === 'checking' || step === 'connecting'}
      >
        {step === 'access'
          ? `Allow access to ${host}`
          : step === 'connecting'
            ? 'Connecting…'
            : 'Connect'}
      </Button>
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </Form>
  );
};

type PairingStepsProps = { status: DraftStatus };

const PairingSteps: FC<PairingStepsProps> = ({ status }) => {
  // Polling refreshes the draft; the field starts from it once and then owns what's typed.
  const [defaultValues] = useState({ code: status.draft?.code ?? '' });
  const form = useForm({ defaultValues });

  return (
    <form.Field name="code">
      {(field) => (
        <ConnectionCodeForm
          value={field.state.value}
          onChange={field.handleChange}
          onBlur={field.handleBlur}
          status={status}
        />
      )}
    </form.Field>
  );
};

export const PairingForm: FC = () => {
  const draft = usePairingDraft();

  return (
    <section className="pairing-section" aria-label="Connect desktop">
      <div className="section-intro">
        <h2>Connect your desktop app</h2>
        <p className="secondary">
          Open <strong>{EXTENSION_SETTINGS}</strong> and generate a connection code.
        </p>
      </div>
      {draft.data && <PairingSteps status={draft.data} />}
      {draft.error && <ErrorNotice>{errorMessage(draft.error)}</ErrorNotice>}
      <p className="secondary pairing-note">
        Captures go to your desktop drafts. Nothing is sent to an agent automatically.
      </p>
    </section>
  );
};
