import { useApp } from '@visor/cli-shared/app/context';
import { sectionEntries } from '@visor/cli-shared/app/sections';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import type { NavigationRestore } from '@visor/cli-shared/types/common';
import type { View } from '@visor/cli-shared/types/view';

type EnvToolsProps = {
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

export const EnvTools = ({ onNavigate, onBack, initialRestore }: EnvToolsProps) => {
  const hex = useHex();

  const tools = sectionEntries(useApp().definition.views, 'tools');

  return (
    <box flexDirection="column" gap={1}>
      <SelectMenu
        onBack={onBack}
        items={tools.map(({ label, icon, iconColor, view }) => ({
          label,
          icon,
          iconColor: paint(hex, iconColor),
          value: view.name,
        }))}
        initialRestore={initialRestore}
        spaced
        onSelect={(value, restore) => {
          const tool = tools.find((entry) => entry.view.name === value);

          if (tool) onNavigate(tool.view, restore);
        }}
      />
    </box>
  );
};
