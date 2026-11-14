import type { FrameServer } from '@visor/shared/frame-servers';
import { formatRate } from '@visor/shared/integrations/beszel-format';

/**
 * What a server card's foot says: network both ways, then its temperature and containers, as many
 * of them as there's room for.
 */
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
