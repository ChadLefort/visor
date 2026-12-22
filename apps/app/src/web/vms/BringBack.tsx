import { FolderDown } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useBringBack } from './useBringBack';

export const BringBack: FC<{ folder: string }> = ({ folder }) => {
  const bringBack = useBringBack();

  return (
    <Button
      className="button button-quiet"
      isDisabled={bringBack.isPending}
      onPress={() => bringBack.mutate(folder)}
    >
      <FolderDown size={16} aria-hidden="true" />
      {bringBack.isPending ? 'Bringing commits back...' : 'Bring commits back'}
    </Button>
  );
};
