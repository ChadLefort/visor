import type { VoicePeRing } from '@visor/shared/integrations/home-assistant';
import { Segment } from '@visor/ui/controls/controls';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import type { FC } from 'react';
import { Label, RadioGroup, SwitchButton, SwitchField } from 'react-aria-components';

type VoicePeRingSettingsProps = {
  value: VoicePeRing;
  onChange: (voicePe: VoicePeRing) => void;
  disabled: boolean;
};

export const VoicePeRingSettings: FC<VoicePeRingSettingsProps> = ({
  value,
  onChange,
  disabled,
}) => (
  <section className="connector-voice" aria-labelledby="voice-pe-title">
    <h4 id="voice-pe-title">Voice PE light ring</h4>
    <SwitchField
      isSelected={value.enabled}
      isDisabled={disabled}
      onChange={(enabled) => onChange({ ...value, enabled })}
    >
      <SwitchButton className="switch" data-setting-field>
        <span className="settings-switch-label" data-setting-label>
          <strong>Match the theme</strong>
          <span>
            Each Home Assistant Voice PE lights its ring in your theme's accent when it hears you.
          </span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </SwitchButton>
    </SwitchField>
    <RadioGroup
      className="field"
      value={value.idle}
      orientation="horizontal"
      isDisabled={disabled || !value.enabled}
      onChange={(idle) => {
        if (idle === 'off' || idle === 'glow') onChange({ ...value, idle });
      }}
      data-setting-field
    >
      <Label>While idle</Label>
      <div className="segmented">
        <Segment value="off">Off</Segment>
        <Segment value="glow">Glow</Segment>
      </div>
    </RadioGroup>
    <UnitNumberField
      label="Brightness"
      unit="%"
      minValue={1}
      maxValue={100}
      step={1}
      value={value.brightness}
      onChange={(brightness) => {
        if (Number.isFinite(brightness)) onChange({ ...value, brightness: Math.round(brightness) });
      }}
      isDisabled={disabled || !value.enabled}
      description="The glow and the voice animations both use it."
      data-setting-field
    />
    <p className="bot-muted">
      Visor's firmware for the Voice PE also moves the ring like Visor and shows errors in your
      theme's danger color. See Home Assistant voice in Visor's docs.
    </p>
  </section>
);
