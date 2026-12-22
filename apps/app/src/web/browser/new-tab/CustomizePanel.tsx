import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useId } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { SearchEngineSelect } from '~/web/browser/search/SearchEngineSection';

import { SectionList } from './SectionList';
import { useNewTabSections } from './use-new-tab-choices';

type CustomizePanelProps = { onDone: () => void };

export const CustomizePanel: FC<CustomizePanelProps> = ({ onDone }) => {
  const { reset } = useNewTabSections();
  const heading = useId();

  return (
    <section className="new-tab-customize" aria-labelledby={heading} {...{ [VIM.pane]: true }}>
      <header>
        <h2 id={heading}>Customize new tab</h2>
        <Button className="button button-primary" onPress={onDone}>
          Done
        </Button>
      </header>
      <SectionList disabled={false} />
      <SearchEngineSelect disabled={false} />
      <Button className="button" onPress={reset}>
        Reset sections
      </Button>
    </section>
  );
};
