import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { InstanceMark } from '@visor/ui/marks/InstanceMark';
import type { FC } from 'react';

import { useLinkMember } from '~/web/settings/instances/link-hooks';

type LinkedInstanceMarkProps = { url: string; name: string; label?: string };

export const LinkedInstanceMark: FC<LinkedInstanceMarkProps> = ({ url, name, label }) => {
  const member = useLinkMember(url);

  return <InstanceMark {...(member ?? { name })} label={label} />;
};

export const LinkedInstanceBadge: FC<{ url: string; name: string }> = ({ url, name }) => {
  const member = useLinkMember(url);

  return <InstanceBadge name={member?.name ?? name} color={member?.color} icon={member?.icon} />;
};
