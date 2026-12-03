import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';

import type { View } from '../app/view';
import type { NavigationRestore } from '../navigation/navigation-restore';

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
    />
  );
};
