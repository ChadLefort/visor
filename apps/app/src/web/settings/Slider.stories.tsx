import type { Meta, StoryObj } from '@storybook/react-vite';
import { Label, Slider, SliderOutput } from 'react-aria-components';

import { SettingsSliderTrack } from './SettingsSlider';

const meta = {
  title: 'Settings/Slider',
  component: Slider,
  args: {
    className: 'settings-slider',
    defaultValue: 85,
    minValue: 50,
    maxValue: 100,
    step: 1,
  },
  render: (args) => (
    <Slider {...args} style={{ opacity: 1 }}>
      <Label>Window opacity</Label>
      <SliderOutput style={{ opacity: 1 }}>
        {({ state }) => `${state.getThumbValue(0)}%`}
      </SliderOutput>
      <SettingsSliderTrack />
    </Slider>
  ),
} satisfies Meta<typeof Slider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = {
  args: { isDisabled: true },
};
