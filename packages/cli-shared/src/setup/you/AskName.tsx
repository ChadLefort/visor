import { Picker } from '@visor/cli-shared/popup/Picker';
import { icons } from '@visor/cli-shared/theme/icons';
import { OWNER_NAME_MAX, OwnerNameSchema } from '@visor/shared/auth/auth';
import { useState } from 'react';
import * as z from 'zod/mini';

type AskNameProps = { name: string; onName: (name: string) => void };

const problemWith = (name: string) => {
  if (!name) return 'Enter a name.';

  return z.validate(OwnerNameSchema, name) ? undefined : `Up to ${OWNER_NAME_MAX} characters.`;
};

export const AskName = ({ name: first, onName }: AskNameProps) => {
  const [text, setText] = useState<string>();
  const name = (text ?? first).trim();
  const problem = problemWith(name);

  return (
    <Picker
      title="Your name"
      field={{ icon: icons.user, placeholder: 'Name', first, onText: setText }}
      items={[
        {
          id: 'save',
          label: 'Save',
          detail: problem,
          isOld: problem !== undefined,
          run: () => onName(name),
        },
      ]}
      empty=""
    />
  );
};
