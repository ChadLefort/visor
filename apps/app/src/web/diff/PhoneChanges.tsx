import { useQueryClient } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import { useState } from 'react';
import type { FC } from 'react';

import { AuthGate } from '~/web/auth/AuthGate';
import { useMacHost, useServedInPhone } from '~/web/phone-host/phone-host';
import { useThemeSync } from '~/web/themes/apply';

import { DiffViewer } from './DiffViewer';
import { phoneDiff } from './phone-diff';
import './assets/phone-changes.css';

type PhoneChangesProps = {
  ticketKey: string;
};

export const PhoneChanges: FC<PhoneChangesProps> = ({ ticketKey }) => {
  const client = useQueryClient();
  const inlineComments = useMacHost();
  const [hosted] = useState(() => phoneDiff(client, ticketKey, { inlineComments }));

  useServedInPhone(hosted);
  useThemeSync();

  return (
    <AuthGate pending={<DiffSkeleton label="Reading workspace changes" />}>
      {() => (
        <main className="phone-changes">
          <DiffViewer ticketKey={ticketKey} phone={hosted} />
        </main>
      )}
    </AuthGate>
  );
};
