import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';

/** Run headings share one pane even when their controls render in separate sections. */
export const runHeaderProps = {
  [VIM_ATTRIBUTE.pane]: 'run-header',
  [VIM_ATTRIBUTE.controls]: true,
};
