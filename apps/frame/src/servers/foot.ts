import type { FrameServer } from '@visor/shared/frame/frame-servers';
import { formatRate } from '@visor/shared/integrations/beszel-format';

export const serverFoot = (system: FrameServer, room = 3) =>
  [
    system.network && `↓ ${formatRate(system.network.recv)}  ↑ ${formatRate(system.network.sent)}`,
    system.temperature === undefined ? undefined : `${Math.round(system.temperature)} °C`,
    system.containers === undefined
      ? system.load && `load ${system.load[0].toFixed(1)}`
      : `${system.containers} ${system.containers === 1 ? 'container' : 'containers'}`,
  ]
    .filter(Boolean)
    .slice(0, room)
    .join(' · ');
