import { useNavigate } from '@tanstack/react-router';
import { HELP_LINKS } from '@visor/shared/help/help-links';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Menu as MenuIcon, Power, RotateCw, Settings, SquarePen } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  Header,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Separator,
  Text,
} from 'react-aria-components';

import { useDashboardView } from '~/web/router/workspace-state';
import { useDesktopBridge } from '~/web/shared/desktop-bridge';

import { HELP_ICONS } from './help-icons';
import './assets/app-menu.css';

export const AppMenu: FC<{ onNavigate?: () => void }> = ({ onNavigate }) => {
  const bridge = useDesktopBridge();
  const [, setView] = useDashboardView();
  const navigate = useNavigate();

  if (!bridge?.capabilities.windowControls) return null;

  const { restartBackend, quit } = bridge;

  return (
    <MenuTrigger>
      <TooltipTrigger>
        <Button className="sidebar-toggle app-menu-button" aria-label="Menu">
          <MenuIcon size={20} />
        </Button>
        <Tooltip placement="end">Menu</Tooltip>
      </TooltipTrigger>
      <ResponsivePopover
        title="Menu"
        className="run-actions-popover app-menu"
        placement="bottom start"
      >
        <Menu className="run-actions-menu" aria-label="Menu">
          <MenuItem
            onAction={() => {
              setView('chat');
              onNavigate?.();
            }}
          >
            <SquarePen size={15} />
            <Text slot="label">New chat</Text>
          </MenuItem>
          <MenuItem
            onAction={() => {
              void navigate({ to: '/settings', search: (previous) => previous });
              onNavigate?.();
            }}
          >
            <Settings size={15} />
            <Text slot="label">Settings</Text>
          </MenuItem>
          <Separator className="app-menu-divider" />
          <MenuSection>
            <Header>Help</Header>
            {HELP_LINKS.map(({ id, label, url }) => {
              const Icon = HELP_ICONS[id];

              return (
                <MenuItem
                  key={id}
                  textValue={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon size={15} />
                  <Text slot="label">{label}</Text>
                </MenuItem>
              );
            })}
          </MenuSection>
          <Separator className="app-menu-divider" />
          {restartBackend && (
            <MenuItem onAction={() => restartBackend()}>
              <RotateCw size={15} />
              <Text slot="label">Restart Visor</Text>
            </MenuItem>
          )}
          <MenuItem onAction={quit}>
            <Power size={15} />
            <Text slot="label">Quit Visor</Text>
          </MenuItem>
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
