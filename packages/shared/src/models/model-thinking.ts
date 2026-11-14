import type { ThinkingLevel } from '../types';

export const chooseThinkingLevel = (levels: readonly ThinkingLevel[], preferred?: ThinkingLevel) =>
  preferred && levels.includes(preferred) ? preferred : levels.includes('off') ? 'off' : levels[0];
