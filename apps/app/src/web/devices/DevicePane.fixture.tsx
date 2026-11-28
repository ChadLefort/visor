import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { SidePaneContext, useRunSpace, useSidePanes } from '~/web/runs/side-panes/layout';
import { setSidePaneOpen } from '~/web/runs/side-panes/state';

import { DevicePane } from './DevicePane';

const TICKET = 'chat-fixture';

/** The panel beside a conversation's column, laid out as the run's workspace lays it out. */
export const DeviceWorkspace = () => {
  const { observe, workspace, width } = useRunSpace();
  const panes = useSidePanes({ ticketKey: TICKET, isMobile: false, workspace, width });

  return (
    <div
      ref={observe}
      className="run-workspace"
      {...panes.workspaceProps}
      style={{ ...panes.workspaceProps.style, height: '100dvh' }}
    >
      <main />
      <SidePaneContext value={panes.layout}>
        <DevicePane ticketKey={TICKET} />
      </SidePaneContext>
    </div>
  );
};

/** Opens the device panel, as the conversation's toolbar does. */
export const openDevicePanel = () => setSidePaneOpen('device', TICKET, true);

const element = document.getElementById('root');

if (element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  openDevicePanel();
  createRoot(element).render(
    <QueryClientProvider client={client}>
      <DeviceWorkspace />
    </QueryClientProvider>,
  );
}
