import { isRemote } from '@visor/shared/needs-you/listed-needs';
import type { AttentionItem } from '@visor/shared/needs-you/listed-needs';
import { InstanceName } from '@visor/ui/marks/InstanceMark';
import type { FC } from 'react';

import { attentionDetail } from './attention';

export const AttentionDetail: FC<{ item: AttentionItem }> = ({ item }) => {
  const detail = attentionDetail(item);

  if (!isRemote(item)) return detail;

  return (
    <>
      <InstanceName {...item.instance} />
      {detail && ` · ${detail}`}
    </>
  );
};
