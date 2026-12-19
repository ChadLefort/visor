import type { ThermalTone } from '@visor/shared/integrations/beszel-format';

export const TONE_COLORS = {
  normal: 'var(--teal)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
} satisfies Record<ThermalTone, string>;
