import { useApp } from '@visor/cli-shared/app/context';
import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { closePopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import type { NoteLine } from '@visor/cli-shared/popup/PickerNote';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import {
  loginCode,
  loginDone,
  loginPage,
  loginTitle,
  PROVIDER_COPY,
} from '@visor/shared/setup/provider-copy';
import type { ModelLoginState, ModelProvider } from '@visor/shared/setup/setup';
import { useState } from 'react';
import * as z from 'zod/mini';

import { useReadAgain } from '../flow/settings';
import { useLogins, useStartLogin, useWatchLogin } from './useLogins';

type Prompt = ModelLoginState['prompt'];

const notesOf = (login: ModelLoginState | undefined, provider: ModelProvider): NoteLine[] => {
  const { name, id } = provider;
  const about = PROVIDER_COPY[id]?.note;
  const line = (text: string | undefined, tone: NoteLine['tone']) => (text ? [{ text, tone }] : []);

  if (login?.status === 'done') return line(loginDone(login, name), 'text');

  if (login?.status === 'failed') return line(login.error ?? 'Sign-in failed.', 'error');

  return [
    ...line(about, 'warn'),
    ...line(login?.url && loginPage(name), 'text'),
    ...line(login?.url, 'secondary'),
    ...line(login?.code && loginCode(login.code, name).about, 'text'),
    ...line(login?.code?.userCode, 'secondary'),
    ...line(login?.code?.verificationUri, 'muted'),
    ...line(login?.prompt?.message, 'text'),
    ...line(login?.message, 'muted'),
    ...(login?.url || login?.code || login?.prompt ? [] : line('Starting...', 'muted')),
  ];
};

const fieldOf = (prompt: Prompt, onText: (text: string) => void) =>
  prompt && prompt.type !== 'select'
    ? {
        icon: icons.pencil,
        placeholder: prompt.placeholder ?? 'Paste it here',
        hidden: prompt.type === 'secret',
        onText,
      }
    : undefined;

const useLinkItems = (login: ModelLoginState | undefined, name: string): PickerItem[] => {
  const { chats } = useApp();
  const copy = useCopy();
  const run = useRun();
  const url = login?.url ?? login?.code?.verificationUri;

  if (!url) return [];

  const { code } = login ?? {};

  return [
    ...(code
      ? [{ id: 'code', label: 'Copy the code', key: 'c', run: () => copy(code.userCode) }]
      : []),
    {
      id: 'open',
      label: code ? `Open ${loginCode(code, name).host}` : 'Open sign-in page',
      key: 'o',
      run: () => run(() => chats.browse(url)),
    },
    { id: 'address', label: 'Copy the address', key: 'a', run: () => copy(url) },
  ];
};

type SignInProps = { provider: ModelProvider; onDone: () => void };

export const SignIn = ({ provider, onDone }: SignInProps) => {
  const { chats } = useApp();
  const run = useRun();
  const start = useStartLogin();
  const readAgain = useReadAgain();
  const [answer, setAnswer] = useState('');
  const current = useLogins().data?.login;
  const login = current?.provider === provider.id ? current : undefined;
  const links = useLinkItems(login, provider.name);
  const prompt = login?.status === 'waiting' ? login.prompt : undefined;
  const field = fieldOf(prompt, setAnswer);

  useWatchLogin(login?.status === 'waiting');

  const leave = () => {
    closePopup();

    if (login?.status === 'done') onDone();

    run(async () => {
      await chats.post(API_PATHS.cancelModelLogin, {}, z.unknown());
      await readAgain(API_PATHS.setupModels, API_PATHS.availableModels);
    });
  };

  const send = (value: string) =>
    run(async () => {
      await chats.post(API_PATHS.answerModelLogin, { value }, z.unknown());
      await readAgain(API_PATHS.setupModels);
    });

  const waitingItems = (): PickerItem[] => [
    ...(field
      ? [
          {
            id: 'send',
            label: 'Continue',
            isOld: prompt?.type === 'secret' && !answer.trim(),
            run: () => send(answer.trim()),
          },
        ]
      : (prompt?.type === 'select' ? prompt.options : []).map(({ id, label, description }) => ({
          id,
          label,
          detail: description,
          run: () => send(id),
        }))),
    ...links,
    ...(login?.method === 'oauth' && provider.apiKey
      ? [
          {
            id: 'key',
            label: 'Use an API key instead',
            key: 'k',
            run: () => run(() => start(provider, 'api_key')),
          },
        ]
      : []),
  ];

  const again = {
    id: 'again',
    label: 'Try again',
    run: () => run(() => start(provider, login?.method)),
  };

  const items = {
    waiting: waitingItems().map(({ key, ...item }) => (field ? item : { ...item, key })),
    failed: [again],
    done: [{ id: 'done', label: 'Done', run: leave }],
  }[login?.status ?? 'waiting'];

  return (
    <Picker
      key={`${login?.status} ${prompt?.message}`}
      title={login ? loginTitle(login, provider.name) : provider.name}
      wide
      note={notesOf(login, provider)}
      searchable={field !== undefined}
      field={field}
      items={items}
      empty="Esc cancels."
      onLeave={leave}
    />
  );
};
