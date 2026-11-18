import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PASSWORD_MAX_LENGTH } from '@visor/shared/auth';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { draftForm, onDraftSubmit } from '@visor/ui/form';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { ArrowRight, KeyRound } from 'lucide-react';
import { Form, Input, Label, TextField } from 'react-aria-components';

import { PasswordInput } from '@/web/shared/PasswordInput';
import { eyeOf, readAlong } from '@/web/shared/sentinel-eye';
import { TypedText } from '@/web/shared/TypedText';

import { signIn } from './auth-client';
import { frameReturnPath } from './return-path';
import { replaceSession } from './session-cache';
import './assets/login.css';

type Credentials = { username: string; password: string };

const useLoginForm = () => {
  const client = useQueryClient();

  const login = useMutation({
    mutationFn: ({ username, password }: Credentials) => signIn(username, password),
    onSuccess: (session) => {
      replaceSession(client, session);

      // Sent here from the frame's page: back to it, and only to it.
      const back = frameReturnPath(window.location.search, window.location.origin);

      if (back) window.location.assign(back);
    },
  });

  const form = useForm({
    ...draftForm<Credentials>({ username: '', password: '' }, ({ username, password }) =>
      username.trim() && password ? undefined : 'Enter your username and password.',
    ),
    onSubmit: ({ value, formApi }) =>
      login.mutateAsync(value).finally(() => formApi.setFieldValue('password', '')),
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return { form, login, canSubmit };
};

// Sentinel reads its name as it types out, like the launch video's end card.
const NAME = 'Visor';

const readName = (brand: HTMLDivElement | null) =>
  brand
    ? readAlong(
        eyeOf(() => brand.querySelector('.sentinel-pupil')),
        NAME.length,
      )
    : undefined;

export const Login: React.FC = () => {
  const { form, login, canSubmit } = useLoginForm();

  return (
    <main className="login-page">
      <div className="login-brand" ref={readName}>
        <SentinelMark size={96} />
        <TypedText text={NAME} className="login-name" keepCaret />
      </div>
      <Form className="login-card" onSubmit={onDraftSubmit(form)}>
        <header className="login-header">
          <KeyRound size={24} aria-hidden="true" />
          <h1>Sign in</h1>
        </header>
        <form.Field name="username">
          {(field) => (
            <TextField
              className="field"
              name="username"
              autoComplete="username"
              autoFocus
              isRequired
              minLength={3}
              maxLength={30}
              value={field.state.value}
              onChange={field.handleChange}
            >
              <Label>Username</Label>
              <Input />
            </TextField>
          )}
        </form.Field>
        <form.Field name="password">
          {(field) => (
            <TextField
              className="field"
              name="password"
              type="password"
              autoComplete="current-password"
              isRequired
              maxLength={PASSWORD_MAX_LENGTH}
              value={field.state.value}
              onChange={field.handleChange}
            >
              <Label>Password</Label>
              <PasswordInput />
            </TextField>
          )}
        </form.Field>
        {login.error && <ErrorNotice>{errorText(login.error)}</ErrorNotice>}
        <Button type="submit" className="button button-primary" isDisabled={!canSubmit}>
          {login.isPending ? 'Signing in...' : 'Sign in'}
          <ArrowRight size={19} />
        </Button>
      </Form>
    </main>
  );
};
