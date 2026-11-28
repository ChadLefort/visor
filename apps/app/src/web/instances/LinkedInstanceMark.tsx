import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { InstanceMark } from '@visor/ui/InstanceMark';
import type { FC } from 'react';

import { useLinkMember } from '~/web/settings/instances/link-hooks';

type LinkedInstanceMarkProps = { url: string; name: string; label?: string };

/** Another instance's mark as Settings has it there, or made from its name alone once unlinked. */
export const LinkedInstanceMark: FC<LinkedInstanceMarkProps> = ({ url, name, label }) => {
  const member = useLinkMember(url);

  return <InstanceMark {...(member ?? { name })} label={label} />;
};

/** An instance's badge, colored as Settings has it, or by its name alone. */
export const LinkedInstanceBadge: FC<{ url: string; name: string }> = ({ url, name }) => {
  const member = useLinkMember(url);

  return <InstanceBadge name={member?.name ?? name} color={member?.color} icon={member?.icon} />;
};
