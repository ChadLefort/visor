import { IconButton } from '@visor/ui/controls/controls';
import { Mic } from 'lucide-react';

import type { ComposerDictation as Dictating } from './useComposerDictation';

export const DictateButton = ({ dictating }: { dictating: Dictating }) => (
  <IconButton
    label="Dictate"
    className="composer-attach composer-record"
    placement="top"
    isDisabled={dictating.active}
    onPress={dictating.dictation.start}
  >
    <Mic size={18} />
  </IconButton>
);
