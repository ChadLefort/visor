import { Check, Copy, RefreshCw } from 'lucide-react';
import { use } from 'react';
import type { FC, ReactNode, Ref } from 'react';
import {
  Button,
  Input as AriaInput,
  Modal as AriaModal,
  RadioButton,
  RadioField,
  SelectionIndicator,
  Tab,
  ToggleButton,
  Tooltip as AriaTooltip,
  TooltipTrigger as AriaTooltipTrigger,
} from 'react-aria-components';
import type {
  ButtonProps,
  InputProps,
  ModalOverlayProps,
  RadioButtonProps,
  RadioFieldProps,
  TabProps,
  ToggleButtonProps,
  TooltipProps,
  TooltipTriggerComponentProps,
} from 'react-aria-components';

import { spinBeat } from '../feedback/keep-time';

import './assets/tooltip.css';

import { useTextFieldVim } from '../vim/useTextFieldVim';
import type { TextFieldVim } from '../vim/useTextFieldVim';
import { TooltipInset } from './tooltip-inset';
import { useCopy } from './useCopy';

const NOT_A_LOGIN = {
  'data-bwignore': true,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-form-type': 'other',
};

type ControlInputProps = InputProps & {
  ref?: Ref<HTMLInputElement>;
  noPasswordManager?: boolean;
  vim?: TextFieldVim | false;
};

export const Input: FC<ControlInputProps> = ({ noPasswordManager, vim, ...props }) => {
  const own = useTextFieldVim(vim === undefined);
  const keys = vim === undefined ? own.inputProps : vim && vim.inputProps;

  if (!keys) return <AriaInput {...(noPasswordManager ? NOT_A_LOGIN : {})} {...props} />;

  return (
    <AriaInput
      {...(noPasswordManager ? NOT_A_LOGIN : {})}
      {...props}
      {...keys}
      onKeyDownCapture={(event) => {
        props.onKeyDownCapture?.(event);

        if (!event.isPropagationStopped()) keys.onKeyDownCapture(event);
      }}
      onFocus={(event) => {
        props.onFocus?.(event);
        keys.onFocus(event);
      }}
      onPaste={(event) => {
        props.onPaste?.(event);

        if (!event.isDefaultPrevented()) keys.onPaste?.(event);
      }}
      onCut={(event) => {
        props.onCut?.(event);
        keys.onCut?.(event);
      }}
    />
  );
};

export const TooltipTrigger: FC<TooltipTriggerComponentProps> = (props) => (
  <AriaTooltipTrigger delay={100} closeDelay={0} {...props} />
);

export const Tooltip: FC<TooltipProps> = (props) => (
  <AriaTooltip className="button-tooltip" containerPadding={use(TooltipInset)} {...props} />
);

export const Modal: FC<ModalOverlayProps & { ref?: Ref<HTMLDivElement> }> = (props) => (
  <AriaModal data-popup {...props} />
);

type IconButtonProps = Omit<ButtonProps, 'aria-label' | 'children' | 'className'> & {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  placement?: TooltipProps['placement'];
};

export const IconButton: FC<IconButtonProps> = ({
  label,
  hint,
  children,
  className,
  placement = 'bottom',
  ...props
}) => (
  <TooltipTrigger>
    <Button
      className={className ? `icon-button ${className}` : 'icon-button'}
      aria-label={label}
      {...props}
    >
      {children}
    </Button>
    <Tooltip placement={placement}>{hint ? `${label} ${hint}` : label}</Tooltip>
  </TooltipTrigger>
);

type ToggleIconButtonProps = Omit<ToggleButtonProps, 'aria-label' | 'children' | 'className'> & {
  label: string;
  children: ReactNode;
  className?: string;
  placement?: TooltipProps['placement'];
};

export const ToggleIconButton: FC<ToggleIconButtonProps> = ({
  label,
  children,
  className,
  placement = 'bottom',
  ...props
}) => (
  <TooltipTrigger>
    <ToggleButton
      className={className ? `icon-button ${className}` : 'icon-button'}
      aria-label={label}
      {...props}
    >
      {children}
    </ToggleButton>
    <Tooltip placement={placement}>{label}</Tooltip>
  </TooltipTrigger>
);

type CopyButtonProps = { label: string; value: string; icon?: ReactNode };

export const CopyButton: FC<CopyButtonProps> = ({ label, value, icon }) => {
  const { copied, copy } = useCopy();

  return (
    <IconButton
      label={copied ? 'Copied' : label}
      className="copy-button"
      onPress={() => copy(value)}
    >
      {copied ? (
        <Check size={15} aria-hidden="true" />
      ) : (
        (icon ?? <Copy size={15} aria-hidden="true" />)
      )}
    </IconButton>
  );
};

type RefreshIconProps = { size?: number; busy: boolean };

export const RefreshIcon: FC<RefreshIconProps> = ({ size = 16, busy }) => (
  <RefreshCw
    size={size}
    className={busy ? 'spin' : undefined}
    style={spinBeat}
    aria-hidden="true"
  />
);

type RefreshButtonProps = { label: string; fetching: boolean; onRefresh: () => void };

export const RefreshButton: FC<RefreshButtonProps> = ({ label, fetching, onRefresh }) => (
  <IconButton label={label} isDisabled={fetching} onPress={onRefresh}>
    <RefreshIcon busy={fetching} />
  </IconButton>
);

type SegmentIndicatorProps = {
  /** Said outright inside a radio, which doesn't tell the indicator it's picked. */
  isSelected?: boolean;
};

// Must be the first child so CSS :has(> ...) selectors match it.
const SegmentIndicator: FC<SegmentIndicatorProps> = ({ isSelected }) => (
  <SelectionIndicator className="segment-indicator" isSelected={isSelected} />
);

type SegmentProps = Omit<RadioFieldProps, 'children' | 'className' | 'style'> &
  Pick<RadioButtonProps, 'children' | 'className' | 'style'>;

export const Segment: FC<SegmentProps> = ({ children, className, style, ...props }) => (
  <RadioField {...props}>
    <RadioButton className={className ?? 'segment'} style={style}>
      {(values) => (
        <>
          <SegmentIndicator isSelected={values.isSelected} />
          {typeof children === 'function' ? children(values) : children}
        </>
      )}
    </RadioButton>
  </RadioField>
);

export const SegmentTab: FC<TabProps> = ({ children, ...props }) => (
  <Tab {...props}>
    {(values) => (
      <>
        <SegmentIndicator />
        {typeof children === 'function' ? children(values) : children}
      </>
    )}
  </Tab>
);

export const SegmentToggle: FC<ToggleButtonProps> = ({ children, ...props }) => (
  <ToggleButton {...props}>
    {(values) => (
      <>
        <SegmentIndicator />
        {typeof children === 'function' ? children(values) : children}
      </>
    )}
  </ToggleButton>
);
