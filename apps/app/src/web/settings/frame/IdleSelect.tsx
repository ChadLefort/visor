import { idleLabel } from '@visor/frame-shared/layout/editor';
import { FRAME_IDLE_AFTER, FRAME_IDLE_AFTER_DEFAULT } from '@visor/frame-shared/wire/frame';
import type { FrameIdleAfter } from '@visor/frame-shared/wire/frame';
import { ChevronDown } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Button, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';

type IdleProps = {
  value: FrameIdleAfter | undefined;
  onChange: (seconds: FrameIdleAfter) => void;
  className?: string;
  children?: ReactNode;
};

const CHOICES = FRAME_IDLE_AFTER.map((seconds) => ({ id: String(seconds), seconds }));

export const IdleSelect: FC<IdleProps> = ({ value, onChange, className, children }) => (
  <Select
    aria-label="Back to photos after"
    value={String(value ?? FRAME_IDLE_AFTER_DEFAULT)}
    onChange={(key) => {
      const choice = CHOICES.find((item) => item.id === key);

      if (choice) onChange(choice.seconds);
    }}
  >
    <Button className={className ?? 'sp-field sp-select-button sp-idle'}>
      {children ?? <SelectValue />}
      {!children && <ChevronDown size={16} aria-hidden="true" />}
    </Button>
    <Popover className="popover">
      <ListBox items={CHOICES}>
        {(choice) => <ListBoxItem id={choice.id}>{idleLabel(choice.seconds)}</ListBoxItem>}
      </ListBox>
    </Popover>
  </Select>
);
