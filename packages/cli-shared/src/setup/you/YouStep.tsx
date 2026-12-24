import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useRead } from '@visor/cli-shared/chat/backend/useRead';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import {
  AUTH_ENDPOINTS,
  AuthenticationMetadataSchema,
  OwnerNameSchema,
  SessionSchema,
} from '@visor/shared/auth/auth';
import { canSetOwnerPassword, OWNER_PASSWORD_COPY } from '@visor/shared/auth/owner-password';
import * as z from 'zod/mini';

import { GIT_NAME_KEY } from '../client/query-keys';
import { useReadAgain } from '../flow/settings';
import type { StepProps } from '../flow/useSetupFlow';
import { StepPage } from '../frame/StepPage';
import { AskName } from './AskName';
import { AskPassword } from './AskPassword';
import { Eye } from './Eye';

const useName = () => {
  const { chats, setup } = useApp();
  const readAgain = useReadAgain();
  const run = useRun();
  const owner = useRead({ path: AUTH_ENDPOINTS.session, schema: SessionSchema })?.owner;

  const { data: git } = useQuery({
    queryKey: GIT_NAME_KEY,
    queryFn: async () => (await setup.gitName()) ?? null,
    staleTime: Infinity,
  });

  const isGuess = owner?.name === owner?.username && z.validate(OwnerNameSchema, git);
  const name = isGuess && git ? git : owner?.name;

  const save = async (next = name) => {
    if (!next || next === owner?.name) return;

    await chats.post(AUTH_ENDPOINTS.profile, { name: next }, z.unknown());
    await readAgain(AUTH_ENDPOINTS.session);
  };

  return {
    name,
    fromGit: isGuess,
    save,
    ask: () => showPopup(<AskName name={name ?? ''} onName={(next) => run(() => save(next))} />),
  };
};

const usePasswordRow = (): PageRow[] => {
  const hex = useHex();
  const { needsPassword } = useApp().setup;

  const metadata = useRead({
    path: AUTH_ENDPOINTS.metadata,
    schema: AuthenticationMetadataSchema,
  });

  if (metadata?.passwordConfigured) {
    return [
      {
        id: 'password',
        start: <RowName icon={icons.checkmark} color={hex.success} label="Password set" />,
      },
    ];
  }

  if (!metadata || !canSetOwnerPassword(metadata)) return [];

  return [
    {
      id: 'password',
      does: 'Set',
      start: (
        <box flexDirection="column" flexShrink={1}>
          <RowName
            icon={icons.shield}
            color={needsPassword ? hex.warn : hex.info}
            label="Password"
            rest={needsPassword ? 'Not set yet' : 'Optional'}
          />
          <text fg={hex.muted} wrapMode="word" paddingLeft={3}>
            {needsPassword
              ? 'Your browser and phone sign in to this computer with it.'
              : OWNER_PASSWORD_COPY.about}
          </text>
        </box>
      ),
      run: () => showPopup(<AskPassword />),
    },
  ];
};

export const YouStep = ({ flow }: StepProps) => {
  const hex = useHex();
  const { name, fromGit, save, ask } = useName();
  const password = usePasswordRow();

  return (
    <StepPage
      flow={flow}
      above={<Eye />}
      rows={[
        {
          id: 'name',
          does: 'Change',
          start: (
            <RowName
              icon={icons.user}
              color={hex.purple}
              label={name ?? 'Your name'}
              rest={fromGit ? 'From Git' : undefined}
            />
          ),
          run: ask,
        },
        ...password,
      ]}
      onward={[
        {
          label: 'Continue',
          run: async () => {
            await save();
            flow.next();
          },
        },
      ]}
    />
  );
};
