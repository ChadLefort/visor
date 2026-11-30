import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';

import type { NavigationRestore } from '../types/common';
import type { View } from '../types/view';

type RoutedMenuProps = {
  items: SelectMenuItem[];
  routes: Record<string, View>;
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

export const RoutedMenu = ({
  items,
  routes,
  onNavigate,
  onBack,
  initialRestore,
}: RoutedMenuProps) => {
  const handleSelect = (value: string, restore?: NavigationRestore) => {
    const nextView = routes[value];

    if (nextView) {
      onNavigate(nextView, restore);

      return;
    }
  };

  return (
    <SelectMenu
      onBack={onBack}
      items={items}
      onSelect={handleSelect}
      initialRestore={initialRestore}
      spaced
    />
  );
};
