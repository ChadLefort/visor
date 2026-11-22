import { useQueryClient } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import { type FC, useEffect, useState } from 'react';

import { AuthGate } from '@/web/auth/AuthGate';
import { useIsPhoneHost } from '@/web/commands/phone-host';
import { useThemeSync } from '@/web/themes/apply';

import { DiffViewer } from './DiffViewer';
import { phoneDiff } from './phone-diff';
import './assets/phone-changes.css';

type PhoneChangesProps = {
  ticketKey: string;
};

/** A conversation's diff and nothing else, for the iPhone app's Changes to host under its own bar. */
export const PhoneChanges: FC<PhoneChangesProps> = ({ ticketKey }) => {
  const client = useQueryClient();
  const [hosted] = useState(() => phoneDiff(client, ticketKey));
  const phone = useIsPhoneHost();

  useThemeSync();

  useEffect(() => {
    if (phone) hosted.serve();
  }, [phone, hosted]);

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
