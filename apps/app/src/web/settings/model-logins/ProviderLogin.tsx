import { IMAGE_LOGIN, type ModelLoginState, type ModelProvider } from '@visor/shared/setup';
import { errorText } from '@visor/ui/api';
import { hasProviderMark, ProviderIcon } from '@visor/ui/BrandIcons';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { copyText } from '@visor/ui/useCopy';
import { Check, CircleCheck, Copy, ExternalLink, RotateCcw } from 'lucide-react';
import { type FC, useState } from 'react';
import { Label, TextField } from 'react-aria-components';

import { PasswordInput } from '@/web/shared/PasswordInput';

import { useAnswerModelLogin, useCancelModelLogin, useStartModelLogin } from './api';

import '@/web/settings/assets/settings.css';

const copy = (text: string) => void copyText(text);

const AnswerForm: FC<{ prompt: NonNullable<ModelLoginState['prompt']> }> = ({ prompt }) => {
  const [value, setValue] = useState('');
  const answer = useAnswerModelLogin();

  // A blank answer is allowed: Copilot asks for an Enterprise domain, blank for github.com.
  const send = () => answer.mutate(value.trim(), { onSuccess: () => setValue('') });

  if (prompt.type === 'select')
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
          <PasswordInput placeholder={prompt.placeholder} />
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

// The parts of a sign-in, in the order the owner does them: a page or a code, then any question.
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

  if (login.status === 'done')
    return (
      <p className="setup-banner" role="status">
        <CircleCheck size={18} aria-hidden="true" />
        {key ? `Saved your ${name} key.` : `Signed in to ${name}.`}
      </p>
    );

  return (
    <section className="setup-login" role="status" aria-label={`Signing in to ${name}`}>
      <header className="setup-login-heading">
        {login.status === 'waiting' && <SentinelMark className="setup-waiting scanning" />}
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

// Pi calls Anthropic's sign-in "Claude Pro/Max", but Anthropic bills what runs on it at API prices,
// not against the owner's Claude plan, which only Claude Code runs on.
const PROVIDER_COPY: Record<
  string,
  { name?: string; label: string; note?: string; hint?: string }
> = {
  anthropic: {
    label: 'Your Claude account',
    note: 'Billed at API prices, not against your Claude plan.',
  },
  'claude-code': { name: 'Claude Code', label: 'Your Claude plan' },
  // Pi's older ChatGPT sign-in, through Codex's own login, which can read the plan's usage.
  'openai-codex': {
    label: 'Your ChatGPT plan',
    hint: 'The ChatGPT sign-in that shows your plan’s usage.',
  },
};

// Pi labels some sign-ins with the provider's name too, with the sign-in in parentheses.
const signInLabel = ({ id, name, signIn }: ModelProvider) => {
  const own = PROVIDER_COPY[id]?.label;

  if (own) return own;

  if (!signIn) return 'API key';

  if (signIn === name) return 'Your account';

  return /^.+ \((.+)\)$/.exec(signIn)?.[1] ?? signIn;
};

const ProviderMark: FC<{ provider: ModelProvider }> = ({ provider }) => {
  // The image sign-in is ChatGPT's, so it wears OpenAI's mark.
  const mark = provider.id === IMAGE_LOGIN ? 'openai' : provider.id;

  return (
    <span className="setup-provider-mark" data-provider={provider.id} aria-hidden="true">
      {hasProviderMark(mark) ? (
        <ProviderIcon provider={mark} size={24} colored={false} />
      ) : (
        provider.name.slice(0, 1)
      )}
    </span>
  );
};

type ProviderCardProps = {
  provider: ModelProvider;
  busy: boolean;
  onSignIn: (provider: ModelProvider) => void;
  /** Offered only where the card can sign out, and only for a sign-in saved in Pi. */
  onSignOut?: (provider: ModelProvider) => void;
  /** The account's usage at a glance, like its fullest window. */
  usage?: string;
};

// A provider without an account sign-in takes an API key instead.
const signInVerb = (provider: ModelProvider) => (provider.signIn ? 'Sign in' : 'Add key');

export const ProviderCard: FC<ProviderCardProps> = ({
  provider,
  busy,
  onSignIn,
  onSignOut,
  usage,
}) => (
  <li className="setup-provider" data-signed-in={provider.configured || undefined}>
    <ProviderMark provider={provider} />
    <span className="setup-provider-text">
      <strong>{PROVIDER_COPY[provider.id]?.name ?? provider.name}</strong>
      <span>{signInLabel(provider)}</span>
      {PROVIDER_COPY[provider.id]?.note && (
        <span className="setup-provider-note">{PROVIDER_COPY[provider.id]?.note}</span>
      )}
      {PROVIDER_COPY[provider.id]?.hint && (
        <span className="setup-provider-hint">{PROVIDER_COPY[provider.id]?.hint}</span>
      )}
      {usage && <span className="setup-provider-usage">{usage}</span>}
    </span>
    {/* A login whose refresh was revoked still counts as signed in, so it can reconnect. */}
    {provider.configured ? (
      <span className="setup-provider-signed-in">
        <span className="badge badge-accent">
          <Check size={12} strokeWidth={3} aria-hidden="true" /> Signed in
        </span>
        <Button
          className="button button-quiet"
          aria-label={`Reconnect ${provider.name}`}
          isDisabled={busy}
          onPress={() => onSignIn(provider)}
        >
          Reconnect
        </Button>
        {onSignOut && provider.signOut && (
          <Button
            className="button button-quiet"
            aria-label={`Sign out of ${provider.name}`}
            isDisabled={busy}
            onPress={() => onSignOut(provider)}
          >
            Sign out
          </Button>
        )}
      </span>
    ) : (
      <Button
        className="button"
        aria-label={
          provider.signIn ? `Sign in to ${provider.name}` : `Add a key for ${provider.name}`
        }
        isDisabled={busy}
        onPress={() => onSignIn(provider)}
      >
        {signInVerb(provider)}
      </Button>
    )}
  </li>
);

import '@/web/shared/assets/setup-controls.css';
