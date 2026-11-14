import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

type FilterInputProps = {
  value: string;
  focused: boolean;
  onInput: (value: string) => void;
  placeholder: string;
  idlePlaceholder: string;
  statusText?: string;
  inputWidth?: number;
  statusWidth?: number;
  paddingLeft?: number;
};

export const FilterInput = ({
  value,
  focused,
  onInput,
  placeholder,
  idlePlaceholder,
  statusText = '',
  inputWidth = 40,
  statusWidth = 18,
  paddingLeft = 2,
}: FilterInputProps) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={1} paddingLeft={paddingLeft} flexShrink={0} alignItems="center">
      <box height={1} flexShrink={0} alignItems="center">
        <text paddingRight={1} fg={hex.primary}>
          {icons.search}
        </text>
      </box>
      <box width={inputWidth} height={1} flexShrink={0} alignItems="center">
        <input
          focused={focused}
          value={value}
          placeholder={focused ? placeholder : idlePlaceholder}
          onInput={onInput}
          width={inputWidth}
          textColor={hex.text}
          backgroundColor={hex.inputBg}
          cursorColor={hex.primary}
        />
      </box>
      <box width={statusWidth} height={1} flexShrink={0} alignItems="center">
        <text fg={hex.muted}>{statusText}</text>
      </box>
    </box>
  );
};
