import { IconButton } from '@visor/ui/controls';
import { Maximize2, Minimize2 } from 'lucide-react';

export const FocusToggle = ({
  zen,
  onChange,
}: {
  zen: boolean;
  onChange: (enabled: boolean) => void;
}) => (
  <IconButton
    label={zen ? 'Exit focus conversation' : 'Focus conversation'}
    className="focus-toggle"
    data-toolbar-action="focus"
    aria-pressed={zen}
    onPress={() => onChange(!zen)}
  >
    {zen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
  </IconButton>
);
