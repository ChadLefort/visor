import { preloadable } from '@visor/ui/preloadable';

export const Conversation = preloadable(() =>
  import('~/web/conversation/Conversation').then((module) => module.Conversation),
);

export const StartingChat = preloadable(() =>
  import('~/web/vms/StartingChat').then((module) => module.StartingChat),
);

export const EvidencePanel = preloadable(() =>
  import('~/web/runs/details/RunDetails').then((module) => module.EvidencePanel),
);
