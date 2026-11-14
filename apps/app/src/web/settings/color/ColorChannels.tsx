import { ColorArea, ColorSlider, ColorThumb, SliderTrack } from 'react-aria-components';

export const ColorChannels: React.FC = () => (
  <>
    <ColorArea
      className="settings-color-area"
      colorSpace="hsb"
      xChannel="saturation"
      yChannel="brightness"
    >
      <ColorThumb className="settings-color-thumb" />
    </ColorArea>
    <ColorSlider className="settings-color-slider" colorSpace="hsb" channel="hue" aria-label="Hue">
      <SliderTrack className="settings-color-track">
        <ColorThumb className="settings-color-thumb" />
      </SliderTrack>
    </ColorSlider>
  </>
);
