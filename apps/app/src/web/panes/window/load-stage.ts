import { preloadable } from '@visor/ui/preloadable';

export const PaneHeader = preloadable(() =>
  import('../header/PaneHeader').then((module) => module.PaneHeader),
);

export const PanePicker = preloadable(() =>
  import('../picker/PanePicker').then((module) => module.PanePicker),
);

export const PaneStage = preloadable(() =>
  import('../stage/PaneStage').then((module) => module.PaneStage),
);

export const PaneTabs = preloadable(() =>
  import('../tabs/PaneTabs').then((module) => module.PaneTabs),
);

// oxlint-disable-next-line visor/comments -- a header that came after the split would push its page down
export const panes = async () => {
  const [actions] = await Promise.all([
    import('../stage/actions'),
    PaneHeader.preload(),
    PanePicker.preload(),
    PaneStage.preload(),
    PaneTabs.preload(),
  ]);

  return actions;
};

export const tabs = async () => {
  const [actions] = await Promise.all([import('../tabs/tab-actions'), panes()]);

  return actions;
};
