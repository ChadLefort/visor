import type { Meta, StoryObj } from '@storybook/react-vite';
import { Label, Slider, SliderOutput, SliderThumb, SliderTrack } from 'react-aria-components';

const meta = {
  title: 'Controls/Slider',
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
      <SliderTrack className="settings-slider-track">
        {({ state }) => (
          <>
            <span
              className="settings-slider-fill"
              style={{ width: `${state.getThumbPercent(0) * 100}%` }}
            />
            <SliderThumb className="settings-slider-thumb" />
          </>
        )}
      </SliderTrack>
    </Slider>
  ),
} satisfies Meta<typeof Slider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = {
  args: { isDisabled: true },
};
