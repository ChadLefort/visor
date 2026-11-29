import { InstanceName } from '@visor/ui/InstanceMark';
import type { FC } from 'react';

import { attentionDetail, type AttentionItem, isRemote } from './attention';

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
