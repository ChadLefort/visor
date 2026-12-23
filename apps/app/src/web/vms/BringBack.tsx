import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { ArrowDown } from 'lucide-react';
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
      <ArrowDown size={16} aria-hidden="true" />
      {bringBack.isPending ? VM_WORDS.bringingBack : VM_WORDS.bringBack}
    </Button>
  );
};
