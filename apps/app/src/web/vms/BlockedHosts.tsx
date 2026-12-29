import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { VmHostPort } from '@visor/shared/vms/vm-protocol';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { vms, VMS_KEY } from './hooks';
import './assets/project-files.css';

const WORDS = VM_WORDS.blocked;

const nameOf = ({ host, port }: VmHostPort) => `${host}:${port}`;

const useBlockedHosts = (folder: string, updatedAt: string | undefined) => {
  const client = useQueryClient();
  const queryKey = [...VMS_KEY, 'blocked', folder, updatedAt];

  const blocked = useQuery({
    queryKey,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => call(vms.blocked.$get({ query: { folder } }, { init: { signal } })),
  });

  const allow = useMutation({
    retry: false,
    mutationFn: (host: VmHostPort) => call(vms.allow.$post({ json: { folder, ...host } })),
    onSuccess: (left) => client.setQueryData(queryKey, left),
    onError: (error, host) =>
      toast.error(
        WORDS.failed.replace('{host}', () => nameOf(host)),
        { error },
      ),
  });

  return { hosts: blocked.data?.hosts ?? [], allow };
};

export const BlockedHosts: FC<{ folder: string; updatedAt?: string }> = ({ folder, updatedAt }) => {
  const { hosts, allow } = useBlockedHosts(folder, updatedAt);

  if (!hosts.length) return null;

  return (
    <ul className="vm-cards">
      {hosts.map((host) => (
        <li key={nameOf(host)} className="vm-card">
          <strong>{WORDS.host.replace('{host}', () => nameOf(host))}</strong>
          <p>{WORDS.note}</p>
          <div className="vm-card-actions">
            <Button
              className="text-button"
              aria-label={WORDS.allowLabel.replace('{host}', () => nameOf(host))}
              isDisabled={allow.isPending}
              onPress={() => allow.mutate(host)}
            >
              {allow.isPending && nameOf(allow.variables) === nameOf(host)
                ? WORDS.allowing
                : WORDS.allow}
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
};
