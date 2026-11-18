import { InstanceMark } from '@visor/ui/InstanceMark';
import type { FC } from 'react';

import { useLinkMember } from '@/web/orchestration/instances';

type LinkedInstanceMarkProps = { url: string; name: string; label?: string; iconOnly?: boolean };

/** Another instance's mark as Settings has it there, or made from its name alone once unlinked. */
export const LinkedInstanceMark: FC<LinkedInstanceMarkProps> = ({ url, name, label, iconOnly }) => {
  const member = useLinkMember(url);

  return <InstanceMark {...(member ?? { name })} label={label} iconOnly={iconOnly} />;
};
