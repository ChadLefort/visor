import { ToggleIconButton } from '@visor/ui/controls/controls';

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
    <ToggleIconButton
      label={label}
      className="focus-toggle"
      data-toolbar-action="focus"
      isSelected={zen}
      onChange={toggle}
    >
      <Icon size={18} />
    </ToggleIconButton>
  );
};
