import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { answerKey } from '@visor/cli-shared/chat/backend/query-keys';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { icons } from '@visor/cli-shared/theme/icons';
import { AUTH_ENDPOINTS, PASSWORD_LENGTH } from '@visor/shared/auth/auth';
import { newPasswordProblem, PASSWORD_MISMATCH } from '@visor/shared/auth/owner-password';
import { useState } from 'react';
import * as z from 'zod/mini';

const ConfirmPassword = ({ password }: { password: string }) => {
  const { chats } = useApp();
  const client = useQueryClient();
  const { toast } = useToast();
  const run = useRun();
  const [again, setAgain] = useState('');
  const matches = again === password;

  const save = async () => {
    await chats.post(AUTH_ENDPOINTS.password, { password }, z.unknown());
    await client.invalidateQueries({ queryKey: answerKey(AUTH_ENDPOINTS.metadata) });
    toast('Password set');
  };

  return (
    <Picker
      title="Confirm password"
      field={{ icon: icons.shield, placeholder: 'Type it again', hidden: true, onText: setAgain }}
      items={[
        {
          id: 'save',
          label: 'Set password',
          detail: again && !matches ? PASSWORD_MISMATCH : undefined,
          isOld: !matches,
          run: () => run(save),
        },
      ]}
      empty=""
    />
  );
};

const confirmPassword = (password: string) => showPopup(<ConfirmPassword password={password} />);

export const AskPassword = () => {
  const [password, setPassword] = useState('');
  const problem = newPasswordProblem(password);

  return (
    <Picker
      title="Password"
      about={`${PASSWORD_LENGTH}, never shown`}
      field={{ icon: icons.shield, placeholder: 'New password', hidden: true, onText: setPassword }}
      items={[
        {
          id: 'next',
          label: 'Continue',
          detail: password ? problem : undefined,
          isOld: problem !== undefined,
          run: () => confirmPassword(password),
        },
      ]}
      empty=""
    />
  );
};
