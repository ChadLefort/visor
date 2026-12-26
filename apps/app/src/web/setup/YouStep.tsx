import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PASSWORD_LENGTH, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@visor/shared/auth/auth';
import {
  canSetOwnerPassword,
  newPasswordProblem,
  OWNER_PASSWORD_COPY,
  PASSWORD_MISMATCH,
  usernameNote,
} from '@visor/shared/auth/owner-password';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import { Check, CircleCheck, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FC } from 'react';
import { Button, Form } from 'react-aria-components';

import { getAuthenticationMetadata, setOwnerPassword } from '~/web/auth/auth-client';
import { OwnerUsername } from '~/web/auth/OwnerUsername';
import { useSession } from '~/web/auth/queries';
import { ProfileFields } from '~/web/profile/ProfileFields';

import { SetupOption } from './SetupOption';
import '~/web/runs/assets/lifecycle.css';

const AUTHENTICATION_KEY = ['authentication', 'setup'] as const;

type PasswordDraft = { password: string; confirm: string };

const useNewPasswordForm = (onSaved: () => Promise<unknown>) => {
  const save = useMutation({ mutationFn: setOwnerPassword, onSuccess: onSaved });

  const form = useForm({
    ...draftForm<PasswordDraft>({ password: '', confirm: '' }, ({ password, confirm }) => {
      const problem = newPasswordProblem(password);

      if (problem) return problem;

      return password === confirm ? undefined : PASSWORD_MISMATCH;
    }),
    onSubmit: async ({ value, formApi }) => {
      await save.mutateAsync(value.password);
      resetDraft(formApi);
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);
  const pending = useSelector(form.store, (state) => state.isSubmitting);

  const mismatch = useSelector(
    form.store,
    ({ values }) => Boolean(values.confirm) && values.password !== values.confirm,
  );

  return { form, error: save.error, canSubmit, pending, mismatch };
};

type NewPasswordProps = {
  username?: string;
  onSaved: () => Promise<unknown>;
  disallow?: readonly string[];
};

const NewPassword: FC<NewPasswordProps> = ({ username, onSaved, disallow }) => {
  const { form, error, canSubmit, pending, mismatch } = useNewPasswordForm(onSaved);

  return (
    <Form className="setup-password" validationBehavior="aria" onSubmit={onDraftSubmit(form)}>
      <OwnerUsername />
      {username && <p className="setup-muted">{usernameNote(username)}</p>}
      <form.Field name="password">
        {(field) => (
          <PasswordField
            label="Password"
            description={`${PASSWORD_LENGTH}.`}
            autoComplete="new-password"
            showStrength
            disallow={disallow}
            value={field.state.value}
            onChange={field.handleChange}
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
          />
        )}
      </form.Field>
      <form.Field name="confirm">
        {(field) => (
          <PasswordField
            label="Confirm password"
            autoComplete="new-password"
            value={field.state.value}
            onChange={field.handleChange}
            isInvalid={mismatch}
            errorMessage={PASSWORD_MISMATCH}
          />
        )}
      </form.Field>
      <Button className="button" type="submit" isDisabled={!canSubmit}>
        {pending ? 'Setting...' : 'Set password'}
      </Button>
      {error && <ErrorNotice>{errorText(error)}</ErrorNotice>}
    </Form>
  );
};

const PasswordOption: FC = () => {
  const client = useQueryClient();
  const owner = useSession().data?.owner;
  const metadata = useQuery({ queryKey: AUTHENTICATION_KEY, queryFn: getAuthenticationMetadata });

  if (metadata.isPending) return null;

  if (metadata.data?.passwordConfigured) {
    return (
      <div className="setup-row" data-tone="ready">
        <CircleCheck size={20} aria-hidden="true" />
        <div className="setup-row-text">
          <strong>{OWNER_PASSWORD_COPY.title}</strong>
          {owner && <span className="setup-muted">{usernameNote(owner.username)}</span>}
        </div>
        <span className="badge badge-accent">Password set</span>
      </div>
    );
  }

  return (
    <SetupOption
      icon={Smartphone}
      title={OWNER_PASSWORD_COPY.title}
      description={OWNER_PASSWORD_COPY.about}
      badge="Optional"
    >
      {metadata.data && !canSetOwnerPassword(metadata.data) ? (
        <p className="setup-muted">Set a password from the desktop app, in its Settings.</p>
      ) : (
        <NewPassword
          username={owner?.username}
          disallow={owner ? [owner.username, owner.name] : undefined}
          onSaved={() => client.invalidateQueries({ queryKey: AUTHENTICATION_KEY })}
        />
      )}
    </SetupOption>
  );
};

const { stages: WELCOME_STAGES } = DEFAULT_WORKFLOW;

const stillMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const useStageDemo = () => {
  const [done, setDone] = useState(() => (stillMotion() ? WELCOME_STAGES.length : 0));

  useEffect(() => {
    if (done >= WELCOME_STAGES.length) return;

    const timer = setTimeout(() => setDone((previous) => previous + 1), done ? 520 : 900);

    return () => clearTimeout(timer);
  }, [done]);

  return done;
};

const stageState = (index: number, done: number) => {
  if (index < done) return 'completed';

  return index === done ? 'running' : 'pending';
};

const WelcomeStages: FC = () => {
  const done = useStageDemo();

  return (
    <ol className="stages setup-stages" aria-label="Every ticket moves through these stages">
      {WELCOME_STAGES.map((stage, index) => {
        const state = stageState(index, done);

        return (
          <li
            key={stage.id}
            className={`stage${state === 'running' ? ' stage-current' : ''}`}
            data-state={state}
          >
            <span className="stage-marker" aria-hidden="true">
              {state === 'completed' && <Check size={12} strokeWidth={3} />}
              {state === 'running' && <span className="stage-current-dot" />}
              {state === 'pending' && index + 1}
            </span>
            <span className="stage-label">{stage.name}</span>
          </li>
        );
      })}
    </ol>
  );
};

export const YouStep: FC = () => (
  <>
    <WelcomeStages />
    <ProfileFields saveButton={false} />
    <PasswordOption />
  </>
);
