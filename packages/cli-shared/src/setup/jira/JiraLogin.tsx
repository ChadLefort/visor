import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { errorMessage } from '@visor/cli-shared/error-message';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { closePopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import type { NoteLine } from '@visor/cli-shared/popup/PickerNote';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { JIRA_LOGIN_COPY, jiraSiteOf } from '@visor/shared/jira/jira-login';
import type { JiraLoginUpdate, JiraSavedLogin } from '@visor/shared/jira/jira-login';
import { useState } from 'react';
import * as z from 'zod/mini';

import { useReadAgain } from '../flow/settings';

export const useSaveJiraLogin = () => {
  const { chats } = useApp();
  const readAgain = useReadAgain();

  return async (update: JiraLoginUpdate) => {
    await chats.post(API_PATHS.jiraConnection, update, z.unknown());
    await readAgain(API_PATHS.jiraConnection, API_PATHS.jiraBoards, API_PATHS.jiraBoardIssues);
  };
};

const FIELDS = {
  url: {
    label: JIRA_LOGIN_COPY.address,
    icon: icons.globe,
    placeholder: JIRA_LOGIN_COPY.addressExample,
  },
  email: {
    label: JIRA_LOGIN_COPY.email,
    icon: icons.user,
    placeholder: JIRA_LOGIN_COPY.emailExample,
  },
  token: { label: JIRA_LOGIN_COPY.token, icon: icons.shield, placeholder: JIRA_LOGIN_COPY.token },
};

type Asked = keyof typeof FIELDS;

const isSaved = (login: JiraSavedLogin | undefined, url: string, email: string) =>
  login?.tokenSet === true && jiraSiteOf(url) === login.url && email === login.email;

type JiraLoginProps = { login?: JiraSavedLogin; onSaved: () => void };

export const JiraLogin = ({ login, onSaved }: JiraLoginProps) => {
  const browse = useBrowse();
  const save = useSaveJiraLogin();
  const [asked, setAsked] = useState<Asked>('url');

  const [typed, setTyped] = useState({
    url: login?.url ?? '',
    email: login?.email ?? '',
    token: '',
  });

  const url = typed.url.trim();
  const email = typed.email.trim();
  const token = typed.token.trim();
  const saved = isSaved(login, url, email);
  const { label, icon, placeholder } = FIELDS[asked];

  const { mutate, isPending, error } = useMutation({
    mutationFn: () => save({ url, email, ...(token && { token }) }),
    gcTime: 0,
  });

  const back = (field: 'url' | 'email'): PickerItem => ({
    id: field,
    label: FIELDS[field].label,
    detail: typed[field],
    run: () => setAsked(field),
  });

  const items: Record<Asked, PickerItem[]> = {
    url: [{ id: 'next', label: 'Continue', isOld: !url, run: () => setAsked('email') }],
    email: [
      { id: 'next', label: 'Continue', isOld: !email, run: () => setAsked('token') },
      back('url'),
    ],
    token: [
      {
        id: 'save',
        label: isPending
          ? JIRA_LOGIN_COPY.checking
          : login?.tokenSet
            ? JIRA_LOGIN_COPY.save
            : JIRA_LOGIN_COPY.connect,
        isOld: isPending || !(token || saved),
        run: () => mutate(undefined, { onSuccess: onSaved }),
      },
      {
        id: 'create',
        label: JIRA_LOGIN_COPY.tokenLink,
        run: () => browse(JIRA_LOGIN_COPY.tokenUrl),
      },
      back('url'),
      back('email'),
    ],
  };

  const note: NoteLine[] = [
    ...(error ? [{ text: errorMessage(error), tone: 'error' as const }] : []),
    ...(asked === 'token'
      ? [
          { text: JIRA_LOGIN_COPY.tokenAbout, tone: 'text' as const },
          { text: JIRA_LOGIN_COPY.tokenUrl, tone: 'secondary' as const },
        ]
      : []),
  ];

  return (
    <Picker
      key={asked}
      title={label}
      wide
      note={note.length ? note : undefined}
      field={{
        icon,
        placeholder: asked === 'token' && saved ? JIRA_LOGIN_COPY.tokenSaved : placeholder,
        first: typed[asked],
        hidden: asked === 'token',
        onText: (text) => setTyped((before) => ({ ...before, [asked]: text })),
      }}
      items={items[asked]}
      empty=""
      onLeave={closePopup}
    />
  );
};
