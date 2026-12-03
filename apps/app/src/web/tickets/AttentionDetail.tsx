import { InstanceName } from '@visor/ui/marks/InstanceMark';
import type { FC } from 'react';

import { attentionDetail, isRemote } from './attention';
import type { AttentionItem } from './attention';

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
