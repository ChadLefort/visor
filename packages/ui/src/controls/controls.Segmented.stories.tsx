import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import {
  Label,
  RadioGroup,
  TabList,
  TabPanel,
  Tabs,
  ToggleButtonGroup,
} from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Segment, SegmentTab, SegmentToggle } from './controls';

const meta = {
  title: 'Controls/Segmented',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const RadioSegments: Story = {
  render: () => {
    const [mode, setMode] = useState('auto');

    return (
      <RadioGroup className="field" value={mode} onChange={setMode} orientation="horizontal">
        <Label>Workflow mode</Label>
        <div className="segmented">
          <Segment value="manual">Manual</Segment>
          <Segment value="auto">Auto</Segment>
          <Segment value="paused">Paused</Segment>
        </div>
      </RadioGroup>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('radio', { name: 'Manual' }));
    await expect(canvas.getByRole('radio', { name: 'Manual' })).toBeChecked();
  },
};

export const TabSegments: Story = {
  render: () => (
    <Tabs defaultSelectedKey="overview">
      <TabList className="segmented" aria-label="Run views">
        <SegmentTab id="overview" className="segment">
          Overview
        </SegmentTab>
        <SegmentTab id="changes" className="segment">
          Changes
        </SegmentTab>
        <SegmentTab id="checks" className="segment">
          Checks
        </SegmentTab>
      </TabList>
      <TabPanel id="overview" style={{ marginTop: 'var(--space-3)' }}>
        Current stage: Validate.
      </TabPanel>
      <TabPanel id="changes" style={{ marginTop: 'var(--space-3)' }}>
        4 files changed in this branch.
      </TabPanel>
      <TabPanel id="checks" style={{ marginTop: 'var(--space-3)' }}>
        All required checks passed.
      </TabPanel>
    </Tabs>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('tab', { name: 'Changes' }));
    await expect(canvas.getByText('4 files changed in this branch.')).toBeVisible();
  },
};

export const ToggleSegments: Story = {
  render: () => (
    <ToggleButtonGroup
      className="segmented"
      aria-label="Diff layout"
      selectionMode="single"
      disallowEmptySelection
      defaultSelectedKeys={['unified']}
    >
      <SegmentToggle id="unified" className="segment" style={{ border: 0, background: 'none' }}>
        Unified
      </SegmentToggle>
      <SegmentToggle id="split" className="segment" style={{ border: 0, background: 'none' }}>
        Side by side
      </SegmentToggle>
    </ToggleButtonGroup>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const split = canvas.getByRole('radio', { name: 'Side by side' });

    await userEvent.click(split);
    await expect(split).toHaveAttribute('aria-checked', 'true');
  },
};
