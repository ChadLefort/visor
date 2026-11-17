import { IconButton } from '@visor/ui/controls';

import { focusToggle } from './layout-toggles';

export const FocusToggle = ({
  zen,
  onChange,
}: {
  zen: boolean;
  onChange: (enabled: boolean) => void;
}) => {
  const { label, icon: Icon, toggle } = focusToggle(zen, onChange);

  return (
    <IconButton
      label={label}
      className="focus-toggle"
      data-toolbar-action="focus"
      aria-pressed={zen}
      onPress={toggle}
    >
      <Icon size={18} />
    </IconButton>
  );
};
