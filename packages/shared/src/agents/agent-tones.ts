import type { PaletteKey } from '../appearance/themes';
import type { AgentColor } from './stage-agents';

export const AGENT_TONES = {
  red: 'red',
  orange: 'orange',
  yellow: 'yellow',
  green: 'green',
  cyan: 'cyan',
  teal: 'teal',
  blue: 'blue',
  purple: 'purple',
  magenta: 'purple',
  gray: 'muted',
} as const satisfies Record<AgentColor, PaletteKey>;

export const AGENT_TONE_FALLBACK = 'teal' satisfies PaletteKey;

export const agentTone = (color?: AgentColor) => (color ? AGENT_TONES[color] : AGENT_TONE_FALLBACK);
