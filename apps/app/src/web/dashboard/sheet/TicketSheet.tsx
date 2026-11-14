import { type Dashboard } from '@visor/shared/dashboard';
import { Menu as MenuIcon } from 'lucide-react';

import { SideSheet } from '@/web/dashboard/sheet/SideSheet';
import { Sidebar } from '@/web/shell/Sidebar';

export const TicketSheet = ({
  dashboard,
  selected,
  onSelect,
  zen,
  isOpen,
  onOpenChange,
}: {
  dashboard?: Dashboard;
  selected: string;
  onSelect: (key: string) => void;
  zen: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) => (
  <SideSheet
    side="left"
    title="Navigation"
    icon={<MenuIcon size={18} />}
    availableOnDesktop={zen}
    isOpen={isOpen}
    onOpenChange={onOpenChange}
  >
    {(close) => (
      <Sidebar
        dashboard={dashboard}
        selected={selected}
        onSelect={(key) => {
          onSelect(key);
          close();
        }}
        onTaskCreated={close}
        onNavigate={close}
      />
    )}
  </SideSheet>
);
