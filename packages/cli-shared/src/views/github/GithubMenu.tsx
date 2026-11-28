import { RoutedMenu } from '@visor/cli-shared/components/RoutedMenu';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { NavigationRestore } from '@visor/cli-shared/types/common';
import type { View } from '@visor/cli-shared/types/view';

type GithubMenuProps = {
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

export const GithubMenu = ({ onNavigate, onBack, initialRestore }: GithubMenuProps) => {
  const hex = useHex();

  const items = [
    { label: 'My PRs', value: 'my-prs', icon: icons.github, iconColor: hex.secondary },
    {
      label: 'Review Requests',
      value: 'review-requests',
      icon: icons.profile,
      iconColor: hex.primary,
    },
    { label: 'Actions', value: 'actions', icon: icons.bolt, iconColor: hex.warn },
  ];

  const routes: Record<string, View> = {
    'my-prs': { name: 'github-my-prs' },
    'review-requests': { name: 'github-review-requests' },
    actions: { name: 'github-actions' },
  };

  return (
    <RoutedMenu
      items={items}
      routes={routes}
      onNavigate={onNavigate}
      onBack={onBack}
      initialRestore={initialRestore}
    />
  );
};
