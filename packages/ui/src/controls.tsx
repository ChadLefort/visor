import { Check, Copy, RefreshCw } from 'lucide-react';
import { type FC, type ReactNode, type Ref, use } from 'react';
import {
  Button as AriaButton,
  type ButtonProps,
  Input as AriaInput,
  type InputProps,
  Modal as AriaModal,
  type ModalOverlayProps,
  Radio,
  type RadioProps,
  SelectionIndicator,
  Tab,
  type TabProps,
  TextArea as AriaTextArea,
  type TextAreaProps,
  ToggleButton,
  type ToggleButtonProps,
  Tooltip as AriaTooltip,
  type TooltipProps,
  TooltipTrigger as AriaTooltipTrigger,
  type TooltipTriggerComponentProps,
} from 'react-aria-components';

import './assets/tooltip.css';

import { TooltipInset } from './tooltip-inset';
import { useCopy } from './useCopy';
import { type TextFieldVim, useTextFieldVim } from './vim/useTextFieldVim';

export const Button: FC<ButtonProps & { ref?: Ref<HTMLButtonElement> }> = (props) => (
  <AriaButton {...props} />
);

const NOT_A_LOGIN = {
  'data-bwignore': true,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-form-type': 'other',
};

type ControlInputProps = InputProps & {
  ref?: Ref<HTMLInputElement>;
  /** A search or code field, which password managers keep their badges off. */
  noPasswordManager?: boolean;
  /**
   * With Vim on, the field's own one-line Vim, by default. A field that shows its mode passes its
   * `useTextFieldVim`, and one whose keys mean something else, like Vim mapping keys, passes false.
   */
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

export const TextArea: FC<TextAreaProps & { ref?: Ref<HTMLTextAreaElement> }> = (props) => (
  <AriaTextArea {...props} />
);

export const TooltipTrigger: FC<TooltipTriggerComponentProps> = (props) => (
  <AriaTooltipTrigger delay={100} closeDelay={0} {...props} />
);

export const Tooltip: FC<TooltipProps> = (props) => (
  <AriaTooltip className="button-tooltip" containerPadding={use(TooltipInset)} {...props} />
);

/**
 * React Aria's modal, marked `data-popup` like every floating layer, which keeps its surfaces solid
 * in the Mac app's see-through window.
 */
export const Modal: FC<ModalOverlayProps & { ref?: Ref<HTMLDivElement> }> = (props) => (
  <AriaModal data-popup {...props} />
);

type IconButtonProps = Omit<ButtonProps, 'aria-label' | 'children' | 'className'> & {
  label: string;
  children: ReactNode;
  className?: string;
  placement?: TooltipProps['placement'];
};

// An icon-only button whose label is both its accessible name and its tooltip.
export const IconButton: FC<IconButtonProps> = ({
  label,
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
    <Tooltip placement={placement}>{label}</Tooltip>
  </TooltipTrigger>
);

type ToggleIconButtonProps = Omit<ToggleButtonProps, 'aria-label' | 'children' | 'className'> & {
  label: string;
  children: ReactNode;
  className?: string;
  placement?: TooltipProps['placement'];
};

// An icon-only toggle button whose label is both its accessible name and its tooltip.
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

type RefreshButtonProps = { label: string; fetching: boolean; onRefresh: () => void };

export const RefreshButton: FC<RefreshButtonProps> = ({ label, fetching, onRefresh }) => (
  <IconButton label={label} isDisabled={fetching} onPress={onRefresh}>
    <RefreshCw size={16} className={fetching ? 'spin' : undefined} />
  </IconButton>
);

type SegmentIndicatorProps = {
  /** Said outright inside a radio, which doesn't tell the indicator it's picked. */
  isSelected?: boolean;
};

/**
 * The selected segment's raised background, which slides from the segment picked before to the
 * one picked now, as React Aria moves it. It goes first, where the CSS's `:has(> …)` looks for it.
 */
const SegmentIndicator: FC<SegmentIndicatorProps> = ({ isSelected }) => (
  <SelectionIndicator className="segment-indicator" isSelected={isSelected} />
);

/** One choice in a `.segmented` group, whose highlight slides to it when picked. */
export const Segment: FC<RadioProps> = ({ children, className, ...props }) => (
  <Radio {...props} className={className ?? 'segment'}>
    {(values) => (
      <>
        <SegmentIndicator isSelected={values.isSelected} />
        {typeof children === 'function' ? children(values) : children}
      </>
    )}
  </Radio>
);

/** A tab whose highlight slides to it when picked. */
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

/** A toggle in a single-choice group, whose highlight slides to it when picked. */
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
