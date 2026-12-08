import type { ModelLoginState } from '@visor/shared/setup';
import { errorText } from '@visor/ui/api';
import { IconButton, Input } from '@visor/ui/controls/controls';
import { copyText } from '@visor/ui/controls/useCopy';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { PasswordInput } from '@visor/ui/forms/PasswordField';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { CircleCheck, Copy, ExternalLink, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Label, TextField } from 'react-aria-components';

import { useAnswerModelLogin, useCancelModelLogin, useStartModelLogin } from './api';

import '~/web/settings/assets/settings.css';

const copy = (text: string) => void copyText(text);

const AnswerForm: FC<{ prompt: NonNullable<ModelLoginState['prompt']> }> = ({ prompt }) => {
  const [value, setValue] = useState('');
  const answer = useAnswerModelLogin();

  // A blank answer is allowed: Copilot asks for an Enterprise domain, blank for github.com.
  const send = () => answer.mutate(value.trim(), { onSuccess: () => setValue('') });

  if (prompt.type === 'select') {
    return (
      <div className="setup-choices" role="group" aria-label={prompt.message}>
        <p>{prompt.message}</p>
        {prompt.options.map((option) => (
          <Button key={option.id} className="button" onPress={() => answer.mutate(option.id)}>
            {option.label}
          </Button>
        ))}
      </div>
    );
  }

  return (
    // Not a form of its own: Settings shows this inside the settings form.
    <div className="setup-answer" role="group" aria-label={prompt.message}>
      <TextField
        className="field"
        type={prompt.type === 'secret' ? 'password' : 'text'}
        value={value}
        onChange={setValue}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;

          event.preventDefault();

          if (!answer.isPending) send();
        }}
        data-setting-field
      >
        <Label>{prompt.message}</Label>
        {prompt.type === 'secret' ? (
          <PasswordInput placeholder={prompt.placeholder} autoComplete="off" noPasswordManager />
        ) : (
          <Input placeholder={prompt.placeholder} />
        )}
      </TextField>
      <Button className="button button-primary" isDisabled={answer.isPending} onPress={send}>
        Continue
      </Button>
      {answer.error && <ErrorNotice>{errorText(answer.error)}</ErrorNotice>}
    </div>
  );
};

// Device codes go to the provider's own page, like github.com or auth.openai.com.
const hostOf = (url: string, fallback: string) =>
  URL.canParse(url) ? new URL(url).host : fallback;

const LoginSteps: FC<{ login: ModelLoginState; name: string }> = ({ login, name }) => (
  <ol className="setup-login-steps">
    {login.url && (
      <li>
        <span>Open the {name} sign-in page and approve Visor.</span>
        <a
          className="button button-primary"
          href={login.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink size={16} aria-hidden="true" />
          Open sign-in page
        </a>
      </li>
    )}
    {login.code && (
      <li>
        <span>Copy this code, then enter it on {hostOf(login.code.verificationUri, name)}.</span>
        <span className="setup-code-row">
          <code className="setup-code">{login.code.userCode}</code>
          <IconButton label="Copy code" onPress={() => copy(login.code?.userCode ?? '')}>
            <Copy size={16} />
          </IconButton>
          <a
            className="button button-primary"
            href={login.code.verificationUri}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={16} aria-hidden="true" />
            Open {hostOf(login.code.verificationUri, name)}
          </a>
        </span>
      </li>
    )}
    {login.prompt && (
      <li>
        <AnswerForm key={login.prompt.message} prompt={login.prompt} />
      </li>
    )}
  </ol>
);

type LoginPanelProps = { login: ModelLoginState; name: string };

export const LoginPanel: FC<LoginPanelProps> = ({ login, name }) => {
  const cancel = useCancelModelLogin();
  const start = useStartModelLogin();
  const key = login.method === 'api_key';

  if (login.status === 'done') {
    return (
      <p className="setup-banner" role="status">
        <CircleCheck size={18} aria-hidden="true" />
        {key ? `Saved your ${name} key.` : `Signed in to ${name}.`}
      </p>
    );
  }

  return (
    <section className="setup-login" role="status" aria-label={`Signing in to ${name}`}>
      <header className="setup-login-heading">
        {login.status === 'waiting' && <MascotMark className="setup-waiting scanning" />}
        <strong>{key ? `Add your ${name} key` : `Sign in to ${name}`}</strong>
        {login.status === 'waiting' && (
          <Button className="button button-quiet" onPress={() => cancel.mutate(undefined)}>
            Cancel
          </Button>
        )}
      </header>
      {login.status === 'failed' && (
        <>
          <ErrorNotice>{login.error ?? 'Sign-in failed.'}</ErrorNotice>
          <Button
            className="button"
            isDisabled={start.isPending}
            onPress={() => start.mutate({ provider: login.provider, method: login.method })}
          >
            <RotateCcw size={16} aria-hidden="true" />
            Try again
          </Button>
        </>
      )}
      {login.status === 'waiting' && <LoginSteps login={login} name={name} />}
      {login.message && <p className="setup-muted">{login.message}</p>}
    </section>
  );
};

import '~/web/shared/assets/setup-controls.css';
