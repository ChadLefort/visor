import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import { ReorderList, ReorderRow } from '~/web/order/ReorderList';

import { useNewTabSections } from './use-new-tab-choices';
import { sectionInfo, sectionSettingId } from './words';

type SectionListProps = { disabled: boolean };

export const SectionList: FC<SectionListProps> = ({ disabled }) => {
  const { sections, turn, reorder } = useNewTabSections();

  return (
    <ReorderList label="New tab sections" rows={sections} disabled={disabled} onReorder={reorder}>
      {({ id, on }) => {
        const { name, about, whenOff } = sectionInfo(id);

        return (
          <ReorderRow
            id={id}
            name={name}
            data-setting-id={sectionSettingId(id)}
            data-off={on ? undefined : true}
          >
            <span className="reorder-text">
              <strong>{name}</strong>
              <span>{(!on && whenOff) || about}</span>
            </span>
            <SwitchField
              aria-label={`Show ${name}`}
              isSelected={on}
              isDisabled={disabled}
              onChange={(next) => turn(id, next)}
            >
              <SwitchButton className="switch">
                <span className="switch-track" aria-hidden="true" />
              </SwitchButton>
            </SwitchField>
          </ReorderRow>
        );
      }}
    </ReorderList>
  );
};
