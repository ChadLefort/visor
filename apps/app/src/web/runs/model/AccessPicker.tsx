import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { ShieldCheck } from 'lucide-react';
import type { FC } from 'react';

import { conversation, keyed } from '@/web/data/conversations';

import { RuntimePicker } from './RuntimePicker';

type AccessPickerProps = { ticketKey: string; isDisabled?: boolean };

/** The permission mode the chat's agent runs on, from the ones it offers. It applies from the next message. */
const AccessPicker: FC<AccessPickerProps> = ({ ticketKey, isDisabled }) => {
  const client = useQueryClient();
  const queryKey = ['access', ticketKey];

  const access = useQuery({
    queryKey,
    queryFn: ({ signal }) => call(conversation.access.$get(keyed(ticketKey), { init: { signal } })),
    staleTime: 60_000,
  });

  const choose = useMutation({
    mutationFn: (mode: string) =>
      call(conversation.access.$post({ ...keyed(ticketKey), json: { mode } })),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });

  if (!access.data) return null;

  const current = choose.isPending ? choose.variables : access.data.current;

  return (
    <RuntimePicker
      label="Permissions"
      className="runtime-access"
      icon={<ShieldCheck size={17} />}
      value={current}
      displayValue={access.data.choices.find(({ id }) => id === current)?.label ?? current}
      options={access.data.choices}
      isDisabled={isDisabled === true || choose.isPending}
      onChange={(mode) => choose.mutate(mode)}
    />
  );
};

export default AccessPicker;
