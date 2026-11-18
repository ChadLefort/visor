import { InstanceBadge } from '@visor/ui/InstanceBadge';
import type { FC } from 'react';

import { useLinkMember } from './instances';

/** The badge of the instance a run is on, colored as Settings has it, or by its name alone. */
export const RunInstanceBadge: FC<{ url: string; name: string }> = ({ url, name }) => {
  const member = useLinkMember(url);

  return <InstanceBadge name={member?.name ?? name} color={member?.color} icon={member?.icon} />;
};
