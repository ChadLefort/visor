import { InstanceBadge } from '@visor/ui/InstanceBadge';
import type { FC } from 'react';

import { useLinkedInstance } from '@/web/instances/linked-instances';

/** The badge of the instance a run is on, colored as Settings has it, or by its name alone. */
export const RunInstanceBadge: FC<{ url: string; name: string }> = ({ url, name }) => {
  const member = useLinkedInstance(url);

  return <InstanceBadge name={member?.name ?? name} color={member?.color} icon={member?.icon} />;
};
