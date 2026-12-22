import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { ReorderKeys } from '~/web/order/ReorderList';

import { SectionList } from './SectionList';
import { useNewTabSections } from './use-new-tab-choices';

type NewTabSettingsProps = { disabled: boolean };

export const NewTabSettings: FC<NewTabSettingsProps> = ({ disabled }) => {
  const { reset } = useNewTabSections();

  return (
    <fieldset className="settings-section">
      <legend>New tab</legend>
      <p className="settings-section-description">What a new tab shows, in this order.</p>
      <SectionList disabled={disabled} />
      <div className="reorder-actions">
        <ReorderKeys />
        <Button
          className="button button-quiet"
          isDisabled={disabled}
          onPress={reset}
          data-setting-id="newTab.reset"
        >
          Reset sections
        </Button>
      </div>
    </fieldset>
  );
};
