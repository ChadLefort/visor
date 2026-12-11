import { preloadable } from '@visor/ui/preloadable';

export const Conversation = preloadable(() =>
  import('~/web/conversation/Conversation').then((module) => module.Conversation),
);

export const EvidencePanel = preloadable(() =>
  import('~/web/runs/RunDetails').then((module) => module.EvidencePanel),
);
