import type { ThinkingLevel } from './model-options';

export const chooseThinkingLevel = (levels: readonly ThinkingLevel[], preferred?: ThinkingLevel) =>
  preferred && levels.includes(preferred) ? preferred : levels.includes('off') ? 'off' : levels[0];
